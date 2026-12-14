import type { Anchor, Camera2DClip, Clip, Composition, VisualClip } from "../core/types/index.js";
import type { Point } from "../core/types/visual.js";
import { resolveClipKeyframes } from "../core/keyframes/engine.js";
import { noise1d } from "../core/random/index.js";
import type { FrameConversion } from "../core/time/convert.js";
import { computeClipSpan } from "../core/validation/timeline.js";
import { IDENTITY_MATRIX, type Matrix2D } from "./transform-matrix.js";

export interface Camera2DState {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
  readonly rotation: number;
  readonly pivotX: number;
  readonly pivotY: number;
  readonly shakeX: number;
  readonly shakeY: number;
  readonly shakeRotation: number;
  readonly dof?: { readonly focusDepth?: number; readonly aperture?: number; readonly maxBlur?: number };
  readonly key: string;
}

function findTrackedClip(tracks: readonly Composition["rootTimeline"]["tracks"][number][], targetId: string): VisualClip | null {
  for (const track of tracks) {
    if (track.kind === "audio" || track.kind === "subtitle") continue;
    for (const raw of track.clips) {
      const vc = raw as VisualClip;
      if (vc.id === targetId || vc.name === targetId) return vc;
      if (vc.type === "group" && Array.isArray((vc as { children?: readonly Clip[] }).children)) {
        const inner = findTrackedClip([{ id: "g", name: "g", kind: "visual", clips: (vc as { children: readonly Clip[] }).children } as never], targetId);
        if (inner) return inner;
      }
      if ((vc.type === "scene" || vc.type === "component") && (vc as { timeline?: { tracks?: Composition["rootTimeline"]["tracks"] } }).timeline?.tracks) {
        const inner = findTrackedClip((vc as { timeline: { tracks: Composition["rootTimeline"]["tracks"] } }).timeline.tracks, targetId);
        if (inner) return inner;
      }
    }
  }
  return null;
}

function resolveFollowOffset(
  composition: Composition,
  targetId: string,
  frame: number,
  damping: number,
  fps: number,
): Point | null {
  const clip = findTrackedClip(composition.rootTimeline.tracks, targetId);
  if (!clip) return null;
  const clampDamping = Math.max(0, Math.min(0.99, damping));
  const samples = clampDamping <= 0.01 ? 1 : Math.min(16, Math.max(2, Math.round(clampDamping * 16)));
  const cx = composition.width / 2;
  const cy = composition.height / 2;
  let wSum = 0;
  let accX = 0;
  let accY = 0;
  for (let d = 0; d < samples; d += 1) {
    const f = Math.max(0, frame - d);
    const r = resolveClipKeyframes(clip, f, fps, f) as VisualClip & { x?: number; y?: number };
    const tx = r.transform?.x ?? r.x ?? cx;
    const ty = r.transform?.y ?? r.y ?? cy;
    const w = clampDamping <= 0.01 ? 1 : Math.pow(clampDamping, d);
    accX += tx * w;
    accY += ty * w;
    wSum += w;
  }
  if (wSum <= 0) return null;
  return { x: accX / wSum - cx, y: accY / wSum - cy };
}

export interface ParallaxScale {
  readonly x: number;
  readonly y: number;
}

function resolveAnchorPoint(
  anchor: Anchor | undefined,
  pivot: Point | undefined,
  width: number,
  height: number,
): Point {
  if (pivot) return pivot;
  const ax =
    anchor === "top-left" || anchor === "left" || anchor === "bottom-left"
      ? 0
      : anchor === "top-right" || anchor === "right" || anchor === "bottom-right"
        ? 1
        : 0.5;
  const ay =
    anchor === "top-left" || anchor === "top" || anchor === "top-right"
      ? 0
      : anchor === "bottom-left" || anchor === "bottom" || anchor === "bottom-right"
        ? 1
        : 0.5;
  return { x: ax * width, y: ay * height };
}

/** Resolves effective `(px, py)` parallax multiplier from clip override, track fallback, or `1.0`. */
export function resolveParallaxFactor(
  clip: { readonly depth?: number; readonly parallax?: number | Point } | undefined,
  track: { readonly depth?: number; readonly parallax?: number | Point } | undefined,
): ParallaxScale {
  const spec = clip?.parallax ?? clip?.depth ?? track?.parallax ?? track?.depth;
  if (spec === undefined) return { x: 1, y: 1 };
  if (typeof spec === "number") return { x: spec, y: spec };
  return { x: spec.x, y: spec.y };
}

/** Finds and evaluates the highest-priority active `camera2d` clip at `frame`. */
export function resolveFrameCamera2D(
  composition: Composition,
  frame: number,
  seed: number,
  conversion: FrameConversion,
): Camera2DState | null {
  let chosen: Camera2DClip | null = null;
  let chosenPriority = Number.NEGATIVE_INFINITY;

  for (const track of composition.rootTimeline.tracks) {
    if (track.kind === "audio" || track.kind === "subtitle" || track.kind === "folder" || track.muted === true) {
      continue;
    }
    for (const rawClip of track.clips) {
      if (rawClip.type !== "camera2d" || (rawClip as VisualClip).muted === true) continue;
      const span = computeClipSpan(rawClip as Clip, conversion);
      if (span.startFrames > frame || frame >= span.endFrames) continue;
      const priority = (rawClip as Camera2DClip).priority ?? 0;
      if (chosen === null || priority >= chosenPriority) {
        chosen = rawClip as Camera2DClip;
        chosenPriority = priority;
      }
    }
  }

  if (!chosen) return null;
  const resolved = resolveClipKeyframes(chosen, frame, composition.fps, frame) as Camera2DClip & {
    readonly transform?: { readonly x?: number; readonly y?: number; readonly rotation?: number; readonly scaleX?: number };
  };
  const followDelta = resolved.follow
    ? resolveFollowOffset(composition, resolved.follow, frame, resolved.followDamping ?? 0, composition.fps)
    : null;
  const x = (resolved.x ?? resolved.transform?.x ?? 0) + (followDelta ? followDelta.x + (resolved.followOffset?.x ?? 0) : 0);
  const y = (resolved.y ?? resolved.transform?.y ?? 0) + (followDelta ? followDelta.y + (resolved.followOffset?.y ?? 0) : 0);
  const zoom = Math.max(1e-4, resolved.zoom ?? resolved.transform?.scaleX ?? 1);
  const rotation = resolved.rotation ?? resolved.transform?.rotation ?? 0;
  const pivot = resolveAnchorPoint(resolved.anchor, resolved.pivot, composition.width, composition.height);

  let shakeX = 0;
  let shakeY = 0;
  let shakeRotation = 0;
  if (resolved.shake && resolved.shake.trauma > 0) {
    const trauma = Math.max(0, Math.min(1, resolved.shake.trauma));
    const sq = trauma * trauma;
    const freq = resolved.shake.frequency ?? 12;
    const maxOffset = resolved.shake.maxOffset ?? 20;
    const maxRotation = resolved.shake.maxRotation ?? 3;
    const s = Math.max(0, Math.floor(resolved.shake.seed ?? seed)) >>> 0;
    const t = (frame / conversion.fpsFloat) * freq;
    shakeX = (noise1d((s + 11) >>> 0, t) * 2 - 1) * maxOffset * sq;
    shakeY = (noise1d((s + 23) >>> 0, t) * 2 - 1) * maxOffset * sq;
    shakeRotation = (noise1d((s + 37) >>> 0, t) * 2 - 1) * maxRotation * sq;
  }

  if (x === 0 && y === 0 && zoom === 1 && rotation === 0 && shakeX === 0 && shakeY === 0 && shakeRotation === 0 && !resolved.dof) {
    return null;
  }

  const dofKey = resolved.dof ? `:${resolved.dof.focusDepth ?? 0}:${resolved.dof.aperture ?? 0}:${resolved.dof.maxBlur ?? 0}` : "";
  const key = `${x.toFixed(4)}:${y.toFixed(4)}:${zoom.toFixed(5)}:${rotation.toFixed(4)}:${pivot.x.toFixed(2)}:${pivot.y.toFixed(2)}:${shakeX.toFixed(4)}:${shakeY.toFixed(4)}:${shakeRotation.toFixed(4)}${dofKey}`;
  return {
    x,
    y,
    zoom,
    rotation,
    pivotX: pivot.x,
    pivotY: pivot.y,
    shakeX,
    shakeY,
    shakeRotation,
    ...(resolved.dof ? { dof: resolved.dof } : {}),
    key,
  };
}

/** Computes world-to-viewport 2D affine matrix for a layer scaled by its parallax factor. */
export function resolveCameraLayerMatrix(
  camera: Camera2DState | null,
  parallax: ParallaxScale,
): Matrix2D {
  if (!camera || (parallax.x === 0 && parallax.y === 0)) return IDENTITY_MATRIX;
  const px = parallax.x;
  const py = parallax.y;
  const dx = (camera.x - camera.shakeX) * px;
  const dy = (camera.y - camera.shakeY) * py;
  const sx = Math.max(1e-4, 1 + (camera.zoom - 1) * px);
  const sy = Math.max(1e-4, 1 + (camera.zoom - 1) * py);
  const rotDeg = (camera.rotation + camera.shakeRotation) * ((px + py) * 0.5);
  if (dx === 0 && dy === 0 && sx === 1 && sy === 1 && rotDeg === 0) return IDENTITY_MATRIX;

  const rad = (rotDeg * Math.PI) / 180;
  const cos = rotDeg === 0 ? 1 : Math.cos(rad);
  const sin = rotDeg === 0 ? 0 : Math.sin(rad);
  const a = cos * sx;
  const b = sin * sx;
  const c = -sin * sy;
  const d = cos * sy;
  const ux = -camera.pivotX - dx;
  const uy = -camera.pivotY - dy;
  const tx = a * ux + c * uy + camera.pivotX;
  const ty = b * ux + d * uy + camera.pivotY;
  return [a, b, c, d, tx, ty];
}
