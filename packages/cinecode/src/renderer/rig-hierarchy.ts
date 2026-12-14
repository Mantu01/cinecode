import type { Clip, Composition, VisualClip } from "../core/types/index.js";
import { resolveClipKeyframes } from "../core/keyframes/engine.js";
import { quantizeFrame, timeQuantizeOptionsOf } from "../core/time-quantize.js";
import { computeClipSpan } from "../core/validation/timeline.js";
import type { FrameConversion } from "../core/time/convert.js";
import { createError, ErrorCode } from "../errors/index.js";
import { clipTransform } from "./bounds/transform.js";
import { resolveCameraLayerMatrix, resolveFrameCamera2D, resolveParallaxFactor } from "./camera-2d.js";
import { composeTransformMatrix, IDENTITY_MATRIX, multiplyMatrices, type Matrix2D } from "./transform-matrix.js";

export interface RigResolution {
  readonly mutedKeys: ReadonlySet<string>;
  getWorldMatrix(clip: VisualClip): Matrix2D;
  getAncestorMatrix(clip: VisualClip): Matrix2D;
  getEffectiveFrame(clip: VisualClip, rawFrame: number, fallbackSpanStart?: number): number | null;
  getBaseFrame(clip: VisualClip, rawFrame: number, fallbackSpanStart?: number): number | null;
}

/** Quantizes a timeline frame by track-level cadence options (`timeStep`, `holdFrames`, `timeScale`, `loop`, `muted`). */
export function resolveTrackEffectiveFrame(
  rawFrame: number,
  track: {
    readonly timeStep?: number;
    readonly holdFrames?: number;
    readonly timeScale?: number;
    readonly loop?: boolean | "pingpong";
    readonly muted?: boolean;
    readonly clips?: readonly Clip[];
  } | undefined,
  conversion?: FrameConversion,
): number | null {
  if (!track) return rawFrame;
  if (track.muted === true) return null;
  if (
    track.timeStep === undefined &&
    track.holdFrames === undefined &&
    track.timeScale === undefined &&
    track.loop === undefined
  ) {
    return rawFrame;
  }
  let durationFrames: number | undefined;
  if (track.loop && track.clips && track.clips.length > 0 && conversion) {
    let maxEnd = 0;
    for (const c of track.clips) {
      const span = computeClipSpan(c, conversion);
      if (span.endFrames > maxEnd) maxEnd = span.endFrames;
    }
    if (maxEnd > 0) durationFrames = maxEnd;
  }
  const opts = timeQuantizeOptionsOf(track);
  return quantizeFrame(rawFrame, durationFrames !== undefined ? { ...opts, durationFrames } : opts);
}

function clipRigKey(clip: { readonly id?: string; readonly name?: string }): string | undefined {
  return clip.id ?? clip.name;
}

function clipIntrinsicSize(
  clip: VisualClip,
  fallbackWidth: number,
  fallbackHeight: number,
): { readonly width: number; readonly height: number } {
  const c = clip as VisualClip & { width?: number; height?: number; radius?: number; fontSize?: number; content?: string };
  if (typeof c.width === "number" && typeof c.height === "number") {
    return { width: c.width, height: c.height };
  }
  if (typeof c.radius === "number") {
    return { width: c.radius * 2, height: c.radius * 2 };
  }
  return {
    width: typeof c.width === "number" ? c.width : fallbackWidth,
    height: typeof c.height === "number" ? c.height : fallbackHeight,
  };
}

/**
 * Resolves top-down `parentId` transform chains, muted propagation, and temporal cadence
 * across a list of sibling/track clips without redundant re-evaluation.
 */
export function buildClipRigResolution(
  clips: readonly VisualClip[],
  frame: number,
  fps: number,
  conversion: FrameConversion,
  viewportWidth: number,
  viewportHeight: number,
  extraClips: readonly VisualClip[] = [],
): RigResolution {
  const byKey = new Map<string, VisualClip>();
  for (const clip of extraClips) {
    const key = clipRigKey(clip);
    if (key && !byKey.has(key)) byKey.set(key, clip);
  }
  for (const clip of clips) {
    const key = clipRigKey(clip);
    if (key) byKey.set(key, clip);
  }

  const mutedCache = new Map<VisualClip, boolean>();
  const visitingMute = new Set<VisualClip>();
  const isMutedChain = (clip: VisualClip): boolean => {
    const cached = mutedCache.get(clip);
    if (cached !== undefined) return cached;
    if (visitingMute.has(clip)) return false;
    visitingMute.add(clip);
    let muted = clip.muted === true;
    if (!muted && clip.parentId) {
      const parent = byKey.get(clip.parentId);
      if (parent) muted = isMutedChain(parent);
    }
    visitingMute.delete(clip);
    mutedCache.set(clip, muted);
    return muted;
  };

  const mutedKeys = new Set<string>();
  for (const clip of clips) {
    if (isMutedChain(clip)) {
      const key = clipRigKey(clip);
      if (key) mutedKeys.add(key);
    }
  }

  const effectiveFrameCache = new Map<VisualClip, number | null>();
  const visitingTime = new Set<VisualClip>();
  const resolveEffectiveFrame = (clip: VisualClip, rawFrame: number, fallbackStart = 0): number | null => {
    if (isMutedChain(clip)) return null;
    if (clip === undefined) return rawFrame;
    const keyHit = effectiveFrameCache.get(clip);
    if (keyHit !== undefined && rawFrame === frame) return keyHit;
    if (visitingTime.has(clip)) {
      const key = clip.parentId ?? clipRigKey(clip) ?? clip.type;
      throw createError(
        ErrorCode.CC3007,
        { kind: "parentId", id: key, available: "acyclic parentId hierarchy" },
        { fixHint: `Break cyclic parentId chain: ${[...visitingTime].map((c) => clipRigKey(c) ?? c.type).concat(key).join(" -> ")}` },
      );
    }
    visitingTime.add(clip);
    const parent = clip.parentId ? byKey.get(clip.parentId) : undefined;
    const baseFrame = parent ? resolveEffectiveFrame(parent, rawFrame, fallbackStart) : rawFrame;
    visitingTime.delete(clip);
    if (baseFrame === null) {
      if (rawFrame === frame) effectiveFrameCache.set(clip, null);
      return null;
    }
    const span = computeClipSpan(clip as Clip, conversion);
    const start = span.declared || clip.start !== undefined ? span.startFrames : fallbackStart;
    const local = baseFrame - start;
    const opts = timeQuantizeOptionsOf(clip);
    const q = quantizeFrame(local, {
      ...opts,
      ...(clip.loop && span.declared ? { durationFrames: Math.max(1, span.endFrames - span.startFrames) } : {}),
    });
    const result = q === null ? null : start + q;
    if (rawFrame === frame) effectiveFrameCache.set(clip, result);
    return result;
  };

  const resolveAncestorFrame = (clip: VisualClip, rawFrame: number, fallbackStart = 0): number | null => {
    if (isMutedChain(clip)) return null;
    if (!clip.parentId) return rawFrame;
    const parent = byKey.get(clip.parentId);
    if (!parent) return rawFrame;
    return resolveEffectiveFrame(parent, rawFrame, fallbackStart);
  };

  const ancestorCache = new Map<VisualClip, Matrix2D>();
  const worldCache = new Map<VisualClip, Matrix2D>();
  const visitingMatrix = new Set<VisualClip>();

  const computeWorld = (clip: VisualClip): Matrix2D => {
    const hit = worldCache.get(clip);
    if (hit) return hit;
    if (visitingMatrix.has(clip)) {
      const key = clip.parentId ?? clipRigKey(clip) ?? clip.type;
      throw createError(
        ErrorCode.CC3007,
        { kind: "parentId", id: key, available: "acyclic parentId hierarchy" },
        { fixHint: `Break cyclic parentId chain: ${[...visitingMatrix].map((c) => clipRigKey(c) ?? c.type).concat(key).join(" -> ")}` },
      );
    }
    visitingMatrix.add(clip);
    const baseFrame = resolveAncestorFrame(clip, frame) ?? frame;
    const resolved = resolveClipKeyframes(clip, baseFrame, fps, frame);
    const size = clipIntrinsicSize(resolved, viewportWidth, viewportHeight);
    const localMatrix = composeTransformMatrix(clipTransform(resolved), size.width, size.height);
    const ancestorMatrix = computeAncestor(clip);
    const world = ancestorMatrix === IDENTITY_MATRIX ? localMatrix : multiplyMatrices(ancestorMatrix, localMatrix);
    visitingMatrix.delete(clip);
    worldCache.set(clip, world);
    return world;
  };

  const computeAncestor = (clip: VisualClip): Matrix2D => {
    const hit = ancestorCache.get(clip);
    if (hit) return hit;
    if (!clip.parentId) {
      ancestorCache.set(clip, IDENTITY_MATRIX);
      return IDENTITY_MATRIX;
    }
    const parent = byKey.get(clip.parentId);
    if (!parent) {
      ancestorCache.set(clip, IDENTITY_MATRIX);
      return IDENTITY_MATRIX;
    }
    const parentWorld = computeWorld(parent);
    ancestorCache.set(clip, parentWorld);
    return parentWorld;
  };

  return {
    mutedKeys,
    getWorldMatrix(clip) {
      return computeWorld(clip);
    },
    getAncestorMatrix(clip) {
      return computeAncestor(clip);
    },
    getEffectiveFrame(clip, rawFrame, fallbackStart) {
      return resolveEffectiveFrame(clip, rawFrame, fallbackStart);
    },
    getBaseFrame(clip, rawFrame, fallbackStart) {
      return resolveAncestorFrame(clip, rawFrame, fallbackStart);
    },
  };
}

function appendNestedVisualClips(clips: readonly Clip[], out: VisualClip[], visited = new Set<object>()): void {
  for (const clip of clips) {
    if (!clip || typeof clip !== "object" || visited.has(clip)) continue;
    visited.add(clip);
    if (clip.type === "audio" || clip.type === "sound" || clip.type === "tts") continue;
    out.push(clip as VisualClip);
    if (clip.type === "group" && Array.isArray((clip as { children?: readonly Clip[] }).children)) {
      appendNestedVisualClips((clip as { children: readonly Clip[] }).children, out, visited);
    } else if ((clip.type === "scene" || clip.type === "component") && (clip as { timeline?: { tracks?: readonly { clips?: readonly Clip[] }[] } }).timeline?.tracks) {
      for (const tr of (clip as { timeline: { tracks: readonly { clips?: readonly Clip[] }[] } }).timeline.tracks) {
        if (Array.isArray(tr.clips)) appendNestedVisualClips(tr.clips, out, visited);
      }
    } else if (clip.type === "cel") {
      const celRec = clip as { frames?: readonly unknown[]; cues?: readonly { item?: unknown }[] };
      const nested: Clip[] = [];
      for (const f of celRec.frames ?? []) {
        if (f && typeof f === "object") {
          const item = (f as { kind?: string; clip?: Clip }).kind === "clip" ? (f as { clip?: Clip }).clip : (f as Clip);
          if (item && "type" in item && typeof item.type === "string") nested.push(item);
        }
      }
      for (const cue of celRec.cues ?? []) {
        const raw = cue?.item;
        if (raw && typeof raw === "object") {
          const item = (raw as { kind?: string; clip?: Clip }).kind === "clip" ? (raw as { clip?: Clip }).clip : (raw as Clip);
          if (item && "type" in item && typeof item.type === "string") nested.push(item);
        }
      }
      if (nested.length > 0) appendNestedVisualClips(nested, out, visited);
    }
  }
}

export interface PreparedClipPlanInput {
  readonly rawClip: VisualClip;
  readonly activeClip: VisualClip;
  readonly trackIndex: number;
  readonly ancestorMatrix?: Matrix2D;
  readonly cameraMatrix?: Matrix2D;
  readonly effectiveFrame?: number;
  readonly trackFrame?: number;
}

export interface PlannedRigFrameContext {
  readonly frame: number;
  readonly composition: Composition;
  readonly conversion: FrameConversion;
  readonly width: number;
  readonly height: number;
  readonly seed?: number;
}

/** Resolves track cadence, parent mute state, camera parallax, keyframes, and ancestor rig matrices. */
export function preparePlannedClipInputs(
  activeClips: readonly VisualClip[],
  trackByClip: ReadonlyMap<VisualClip, number>,
  tracks: readonly {
    readonly timeStep?: number;
    readonly holdFrames?: number;
    readonly timeScale?: number;
    readonly loop?: boolean | "pingpong";
    readonly muted?: boolean;
    readonly depth?: number;
    readonly parallax?: number | { readonly x: number; readonly y: number };
    readonly clips?: readonly Clip[];
  }[],
  context: PlannedRigFrameContext,
  extraClips: readonly VisualClip[] = collectCompositionVisualClips(context.composition),
): PreparedClipPlanInput[] {
  const { frame, conversion, width: viewportWidth, height: viewportHeight, composition } = context;
  const fps = composition.fps;
  const camera = resolveFrameCamera2D(composition, frame, context.seed ?? 0, conversion);
  const rigs = new Map<number, RigResolution>();
  const getRig = (atFrame: number): RigResolution => {
    let rig = rigs.get(atFrame);
    if (!rig) {
      rig = buildClipRigResolution(
        activeClips,
        atFrame,
        fps,
        conversion,
        viewportWidth,
        viewportHeight,
        extraClips,
      );
      rigs.set(atFrame, rig);
    }
    return rig;
  };

  const out: PreparedClipPlanInput[] = [];
  for (let i = 0; i < activeClips.length; i++) {
    const rawClip = activeClips[i]!;
    if (rawClip.muted === true || rawClip.type === "camera2d") continue;
    const trackIndex = trackByClip.get(rawClip) ?? 0;
    const track = tracks[trackIndex];
    const trackFrame = resolveTrackEffectiveFrame(frame, track, conversion);
    if (trackFrame === null) continue;
    const rig = getRig(trackFrame);
    const baseFrame = rig.getBaseFrame(rawClip, trackFrame);
    if (baseFrame === null) continue;
    const activeClip = resolveClipKeyframes(rawClip, baseFrame, fps, frame);
    const ancestor = rig.getAncestorMatrix(rawClip);
    const camMatrix = camera ? resolveCameraLayerMatrix(camera, resolveParallaxFactor(activeClip, track)) : IDENTITY_MATRIX;
    const combinedAncestor =
      camMatrix === IDENTITY_MATRIX ? ancestor : ancestor === IDENTITY_MATRIX ? camMatrix : multiplyMatrices(camMatrix, ancestor);
    out.push({
      rawClip,
      activeClip,
      trackIndex,
      ...(combinedAncestor !== IDENTITY_MATRIX ? { ancestorMatrix: combinedAncestor } : {}),
      ...(camMatrix !== IDENTITY_MATRIX ? { cameraMatrix: camMatrix } : {}),
      ...(baseFrame !== frame ? { effectiveFrame: baseFrame } : {}),
      ...(trackFrame !== frame ? { trackFrame } : {}),
    });
  }
  return out;
}

/** Returns true when group children have opaque single-pass alpha parity with full-layer compositing. */
export function hasDirectGroupAlphaParity(children: readonly Clip[]): boolean {
  for (const child of children) {
    if (child.type === "audio" || child.type === "sound" || child.type === "tts") continue;
    const v = child as VisualClip & { readonly shadow?: unknown };
    if (v.muted === true) continue;
    if ((v.opacity ?? 1) < 1 || v.dropShadow !== undefined || v.shadow !== undefined) return false;
    if (v.type === "group" && !hasDirectGroupAlphaParity(v.children)) return false;
  }
  return true;
}

/** Collects all non-audio visual clips (including nested group children) for rig parenting lookups. */
export function collectCompositionVisualClips(composition: Composition): readonly VisualClip[] {
  const out: VisualClip[] = [];
  for (const track of composition.rootTimeline.tracks) {
    if (track.kind === "audio" || track.kind === "subtitle" || track.kind === "folder") continue;
    appendNestedVisualClips(track.clips, out);
  }
  return out;
}
