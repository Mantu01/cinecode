import { createError, ErrorCode } from "../errors/index.js";
import type { SKRSContext2D } from "@napi-rs/canvas";
import { cameraPositionForAngle } from "../core/define/angles.js";
import type { Composition, Model3dClip, MultiCameraClip, Text3dClip } from "../core/types/index.js";
import type { Rect, ShapeDrawParams } from "./shapes/index.js";
import { createDefaultTransform, applyTransform } from "./shapes/index.js";
import { loadCubeMap, loadEquirectangular, proceduralSkybox, renderSkybox, type CubeTexture } from "../3d/env-maps.js";
import { renderMultiCameraFrame } from "./multi-camera.js";
import { textStyle3d } from "../3d/text-extrude.js";
import { extrudeTextMesh, renderTextMesh } from "../3d/text-render.js";
import { parseDurationInput } from "../core/time-input.js";
import { evictOldest, evictOldestWithDispose } from "./pool.js";
import type { RenderSession } from "./session.js";
import type { PreviewCameraState } from "./preview-engine.js";
import type { RenderContext } from "./engine-types.js";

const SKYBOX_CACHE_MAX = 8;

export function resolveSkyboxTexture(composition: Composition, session?: RenderSession): Promise<CubeTexture> | null {
  const config = composition.skybox;
  if (!config) return null;
  if (!session) {
    throw createError(ErrorCode.CC4010, { frame: 0, reason: "RenderSession is required to resolve skybox texture" });
  }
  const key = JSON.stringify(config);
  const cached = session.skyboxCache.get(key);
  if (cached) return cached;
  const loading = (async () => {
    if (config.type === "procedural") return proceduralSkybox();
    if (config.type === "equirectangular" && config.src) return loadEquirectangular(config.src);
    const faces = config.faces;
    if (faces && faces.length >= 6) {
      return loadCubeMap({
        posX: faces[0]!,
        negX: faces[1]!,
        posY: faces[2]!,
        negY: faces[3]!,
        posZ: faces[4]!,
        negZ: faces[5]!,
      });
    }
    return proceduralSkybox();
  })();
  session.skyboxCache.set(key, loading);
  evictOldest(session.skyboxCache, SKYBOX_CACHE_MAX);
  return loading;
}

export async function applySkybox(
  ctx: SKRSContext2D,
  composition: Composition,
  session?: RenderSession,
): Promise<CubeTexture | null> {
  const texture = await resolveSkyboxTexture(composition, session);
  if (!texture) return null;
  renderSkybox(ctx, texture, composition.width, composition.height, {
    exposure: composition.skybox?.exposure,
    yaw: composition.skybox?.yaw,
    pitch: composition.skybox?.pitch,
  });
  return texture;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const rec = value as Record<string, unknown>;
  return `{${Object.keys(rec).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(rec[k])}`).join(",")}}`;
}

export function model3dCacheKey(src: string, materialOverrides?: unknown): string {
  if (!materialOverrides) return src;
  const hash = typeof materialOverrides === "object" ? canonicalJson(materialOverrides) : String(materialOverrides);
  return `${src}::${hash}`;
}

export async function drawModel3dClip(
  ctx: SKRSContext2D,
  clip: Model3dClip,
  bounds: Rect,
  params: ShapeDrawParams,
  context: RenderContext,
): Promise<void> {
  const { composition } = context;
  const { Model3dRenderer } = await import("../3d/renderer.js");
  const cache = context.session.model3dRendererCache;
  const inlineScene = (clip as { scene3d?: import("../3d/scene-builder.js").Scene3dDescriptor }).scene3d;
  const key = model3dCacheKey(inlineScene ? `scene3d:${inlineScene.name}` : clip.src, clip.materialOverrides);
  let renderer = cache.get(key);
  if (renderer) {
    cache.delete(key);
    cache.set(key, renderer);
  } else {
    evictOldestWithDispose(cache, 8);
    renderer = new Model3dRenderer();
    if (inlineScene) {
      renderer.loadScene(inlineScene);
    } else {
      await renderer.loadModel(clip.src);
    }
    cache.set(key, renderer);
  }

  const camera = clip.camera;
  const previewCam = (clip as { previewCamera?: PreviewCameraState }).previewCamera;
  const baseRadius = (camera?.radius ?? 5) * 2;
  const zoom = Math.max(0.1, previewCam?.zoom ?? 1);
  const effectiveRadius = baseRadius / zoom;
  const theta = previewCam?.orbit?.theta ?? 0;
  const phi = previewCam?.orbit?.phi ?? 0;
  const panX = previewCam?.pan?.x ?? 0;
  const panY = previewCam?.pan?.y ?? 0;
  const resolvedCamera = previewCam
    ? {
        position: [
          effectiveRadius * Math.sin(theta) * Math.cos(phi) + panX,
          effectiveRadius * Math.sin(phi) + panY,
          effectiveRadius * Math.cos(theta) * Math.cos(phi),
        ],
        target: [panX, panY, 0],
      }
    : camera?.orbit === true
      ? { position: [0, 0, baseRadius], target: [0, 0, 0] }
      : camera?.position || camera?.target || camera?.fov !== undefined || camera?.angle !== undefined
        ? (() => {
            const angled = camera.angle && !camera.position
              ? cameraPositionForAngle(camera.angle, { target: camera.target, distance: camera.radius })
              : undefined;
            return {
              position: camera.position ? [...camera.position] : angled ? [...angled.position] : undefined,
              target: camera.target ? [...camera.target] : angled ? [...angled.target] : undefined,
              up: camera.up ? [...camera.up] : undefined,
              fov: camera.fov,
              near: camera.near,
              far: camera.far,
            };
          })()
        : undefined;

  const environment = await resolveSkyboxTexture(composition, context.session);
  const canvas = await renderer.renderFrame(context.frame, composition.fps, {
    src: clip.src,
    width: clip.width ?? bounds.width,
    height: clip.height ?? bounds.height,
    environment: environment ?? undefined,
    camera: resolvedCamera,
    backend: context.session.deterministic ? "software" : (previewCam?.backend ?? clip.backend ?? "auto"),
    animation:
      !previewCam && camera?.orbit === true
        ? {
            type: "orbit",
            duration: (() => {
              if (composition.duration === undefined) return 1;
              const parsed = parseDurationInput(composition.duration, composition.fps);
              return parsed.ok ? parsed.seconds : 1;
            })(),
            orbitRadius: camera.radius ?? 5,
            orbitSpeed: camera.speed ?? 0.5,
          }
        : undefined,
    lighting: clip.lighting,
    skeletal: clip.animation,
    materialOverrides: clip.materialOverrides,
  });

  ctx.save();
  if (params.transform)
    applyTransform(
      ctx,
      { ...createDefaultTransform(), ...params.transform },
      bounds.width,
      bounds.height,
    );
  ctx.drawImage(canvas, 0, 0, bounds.width, bounds.height);
  ctx.restore();
}

export async function drawMultiCameraClip(
  ctx: SKRSContext2D,
  clip: MultiCameraClip,
  bounds: Rect,
  params: ShapeDrawParams,
  context: RenderContext,
): Promise<void> {
  const previewCam = (clip as { previewCamera?: PreviewCameraState }).previewCamera;
  const effectiveClip = previewCam?.presetId && clip.cameras[previewCam.presetId]
    ? { ...clip, defaultCameraId: previewCam.presetId, switches: [] }
    : clip;
  const environment = await resolveSkyboxTexture(context.composition, context.session);
  const canvas = await renderMultiCameraFrame(effectiveClip, context.time, {
    frame: context.frame,
    fps: context.conversion.fpsFloat,
    width: Math.max(1, Math.round(clip.width ?? bounds.width)),
    height: Math.max(1, Math.round(clip.height ?? bounds.height)),
    environment: environment ?? undefined,
    session: context.session,
  });
  ctx.save();
  if (params.transform)
    applyTransform(
      ctx,
      { ...createDefaultTransform(), ...params.transform },
      bounds.width,
      bounds.height,
    );
  ctx.drawImage(canvas, 0, 0, bounds.width, bounds.height);
  ctx.restore();
}

export async function drawText3dClip(
  ctx: SKRSContext2D,
  clip: Text3dClip,
  bounds: Rect,
  params: ShapeDrawParams,
  context?: RenderContext,
): Promise<void> {
  const strictFonts = Boolean((context?.composition as { strictFonts?: boolean } | undefined)?.strictFonts);
  const mesh = await extrudeTextMesh(clip, strictFonts, context?.session);
  const material = textStyle3d(clip.frontColor ?? "#ffffff", clip.sideColor, clip.backColor);
  const scale = Math.min(1, bounds.width / Math.max(1, mesh.width));

  ctx.save();
  applyTransform(
    ctx,
    { ...createDefaultTransform(), ...params.transform },
    bounds.width,
    bounds.height,
  );
  if ((params.opacity ?? 1) < 1) {
    ctx.globalAlpha *= params.opacity ?? 1;
  }
  renderTextMesh(ctx, mesh, material, {
    x: bounds.width / 2,
    y: bounds.height / 2,
    scale,
    rotationY: clip.rotationY,
    rotationX: clip.rotationX,
    rotationZ: clip.rotationZ,
    perspective: clip.transform?.perspective,
  });
  ctx.restore();
}
