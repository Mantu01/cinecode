import { createCanvas, type Canvas } from "@napi-rs/canvas";
import { readFile } from "node:fs/promises";
import { dirname, extname, isAbsolute, relative, resolve } from "node:path";
import { createError, ErrorCode } from "../errors/index.js";
import type { CubeTexture } from "./env-maps.js";
import { parseGLB, parseGLTF, type GLTFAPI } from "./gltf-parser.js";
import { decodeGltfTextures } from "./gltf-data.js";
import type { MaterialSlotOverride } from "./materials.js";
import { loadObjScene } from "./obj-loader.js";
import { glbToScene3d, type Scene3dDescriptor } from "./scene-builder.js";
import { buildSkinBindings, buildSkeletonState } from "./skeleton.js";
import type { Mat4, SkeletonState, SkinBinding } from "./skeleton.js";
import { renderScene3d } from "./software-pbr.js";
import { modelScratch, type Model3dScratchStats } from "./pbr.js";
import { requireWebGl2Error, tryAcquireWebGl2, WebGl2Backend } from "./webgl.js";

export type Render3dBackend = "auto" | "software" | "webgl";

export interface Model3dOptions {
  readonly src: string;
  readonly width: number;
  readonly height: number;
  readonly camera?: CameraConfig;
  readonly viewMatrix?: Mat4 | readonly number[];
  readonly projectionMatrix?: Mat4 | readonly number[];
  readonly lighting?: LightingConfig;
  readonly background?: string;
  readonly animation?: AnimationConfig;
  readonly skeletal?: SkeletalAnimationConfig;
  readonly environment?: CubeTexture;
  readonly materialOverrides?: readonly MaterialSlotOverride[];
  readonly backend?: Render3dBackend;
}

export interface SkeletalAnimationConfig {
  readonly clipName?: string;
  readonly speed?: number;
  readonly loop?: boolean;
}

export interface CameraConfig {
  readonly position?: number[];
  readonly target?: number[];
  readonly up?: number[];
  readonly fov?: number;
  readonly near?: number;
  readonly far?: number;
}

export interface LightingConfig {
  readonly ambient?: { color?: string; intensity?: number };
  readonly directional?: {
    color?: string;
    intensity?: number;
    direction?: number[];
    castShadows?: boolean;
    shadowResolution?: number;
  };
}

export interface AnimationConfig {
  readonly type: "orbit" | "dolly" | "path";
  readonly duration: number;
  readonly orbitRadius?: number;
  readonly orbitSpeed?: number;
  readonly path?: Point3d[];
}

export interface Point3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Model3dResult {
  readonly canvas: Canvas;
  readonly frameNumber: number;
}

/** Headless-capable 3D renderer auto-selecting WebGL2 or deterministic CPU Software PBR. */
export class Model3dRenderer {
  private api: GLTFAPI | null = null;
  private scene3d: Scene3dDescriptor | null = null;
  private skeleton: SkeletonState | null = null;
  private skinBindings: readonly SkinBinding[] = [];
  private selectedClip: string | null = null;
  private readonly webgl = new WebGl2Backend();
  private readonly scratch = modelScratch();

  getScratchStats(): Model3dScratchStats {
    return this.scratch.getStats();
  }

  async loadModel(src: string): Promise<void> {
    const ext = extname(src).toLowerCase();
    const baseDir = dirname(src);
    if (ext === ".obj") {
      this.api = null;
      this.scene3d = await loadObjScene(src);
      this.skeleton = null;
      this.skinBindings = [];
      this.selectedClip = null;
      return;
    }
    if (ext === ".gltf") {
      try {
        const json = JSON.parse(await readFile(src, "utf8")) as Record<string, unknown>;
        this.api = parseGLTF(json);
        for (const buf of this.api.buffers) {
          if (buf.uri && !buf.uri.startsWith("data:")) {
            const target = resolve(baseDir, buf.uri);
            const rel = relative(baseDir, target);
            if (!rel.startsWith("..") && !isAbsolute(rel)) {
              const raw = await readFile(target);
              buf.data.set(raw.subarray(0, buf.data.byteLength));
            }
          }
        }
      } catch (error) {
        throw createError(
          ErrorCode.CC2002,
          { type: ext, path: src },
          { cause: error, fixHint: "Verify the .gltf file contains valid JSON conforming to glTF 2.0." },
        );
      }
    } else if (ext === ".glb" || ext === "") {
      try {
        const buf = await readFile(src);
        this.api = await parseGLB(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
      } catch (error) {
        throw createError(
          ErrorCode.CC2002,
          { type: ext || "glb", path: src },
          { cause: error, fixHint: "Provide a valid glTF 2.0 (.glb/.gltf) or Wavefront (.obj) model." },
        );
      }
    } else {
      throw createError(
        ErrorCode.CC2002,
        { type: ext, path: src },
        { fixHint: "Supported 3D model formats are .glb, .gltf, and .obj." },
      );
    }
    this.skeleton = buildSkeletonState(this.api, 0);
    this.skinBindings = buildSkinBindings(this.api);
    this.selectedClip = this.skeleton?.animClips[0]?.name ?? null;
    const textures = await decodeGltfTextures(this.api, baseDir);
    this.scene3d = glbToScene3d(this.api, src, textures);
  }

  loadScene(scene: Scene3dDescriptor): void {
    this.scene3d = scene;
    this.api = null;
    this.skeleton = scene.skeleton ?? null;
    this.skinBindings = scene.skinBindings ?? [];
    this.selectedClip = scene.selectedClip ?? this.skeleton?.animClips[0]?.name ?? null;
  }

  getSceneDescriptor(): Scene3dDescriptor | null {
    return this.scene3d;
  }

  playAnimation(clipName?: string): void {
    if (!this.skeleton) return;
    if (clipName !== undefined && this.skeleton.animClips.some((clip) => clip.name === clipName)) {
      this.selectedClip = clipName;
    } else if (clipName === undefined) {
      this.selectedClip = this.skeleton.animClips[0]?.name ?? null;
    }
  }

  getAnimationClips(): readonly string[] {
    return this.skeleton?.animClips.map((clip) => clip.name) ?? [];
  }

  async renderFrame(frame: number, fps: number, options: Model3dOptions): Promise<Canvas> {
    const requestedBackend = options.backend ?? "auto";
    if (options.skeletal?.clipName !== undefined) {
      this.playAnimation(options.skeletal.clipName);
    }

    if (requestedBackend !== "software" && this.api) {
      const canvas = createCanvas(options.width, options.height);
      const gl = tryAcquireWebGl2(options.width, options.height, canvas);
      if (gl) {
        return this.webgl.render(gl, canvas, this.api, frame, fps, this.skeleton, this.skinBindings, this.selectedClip, options);
      }
      if (requestedBackend === "webgl") requireWebGl2Error();
    } else if (requestedBackend === "webgl") {
      requireWebGl2Error();
    }

    if (this.scene3d) {
      return renderScene3d(this.scene3d, frame, fps, options, this.scratch);
    }
    return createCanvas(Math.max(1, options.width), Math.max(1, options.height));
  }

  dispose(): void {
    this.webgl.dispose();
    this.scratch.dispose();
  }
}
