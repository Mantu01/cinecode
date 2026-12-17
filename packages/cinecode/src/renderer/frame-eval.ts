import type { Clip, Composition, Transform, VisualClip } from "../core/types/index.js";
import { compositionConversion, type FrameConversion } from "../core/time/index.js";
import { computeClipSpan } from "../core/validation/timeline.js";
import { getCompositionVisualClips } from "./composition-index.js";
import {
  collectCompositionVisualClips,
  preparePlannedClipInputs,
  resolveTrackEffectiveFrame,
} from "./rig-hierarchy.js";
import type { RenderSession } from "./session.js";
import { buildHierarchy, shouldSkipTrackOutput, type TrackNode } from "./track-tree.js";
import { IDENTITY_MATRIX, multiplyMatrices, type Matrix2D } from "./transform-matrix.js";

/** One resolved active visual clip on a timeline frame after visibility, solo, rig, keyframe, and camera passes. */
export interface ResolvedFrameClip {
  readonly nodeKey: string;
  readonly rawClip: VisualClip;
  readonly activeClip: VisualClip;
  readonly trackIndex: number;
  readonly trackOpacity: number;
  readonly opacity: number;
  readonly ancestorMatrix?: Matrix2D;
  readonly cameraMatrix?: Matrix2D;
  readonly effectiveFrame?: number;
  readonly trackFrame?: number;
}

/** Decomposes a 2D affine matrix `[a, b, c, d, tx, ty]` into top-left transform fields. */
export function decomposeMatrix2d(m: Matrix2D): {
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  readonly scaleX: number;
  readonly scaleY: number;
} {
  const [a, b, c, d, tx, ty] = m;
  const scaleX = Math.hypot(a, b) || 1;
  const det = a * d - b * c;
  const scaleY = (Math.hypot(c, d) || 1) * (det < 0 ? -1 : 1);
  const rotation = (Math.atan2(b, a) * 180) / Math.PI;
  return { x: tx, y: ty, rotation, scaleX, scaleY };
}

/** Returns the inverse of a 2D affine matrix, or identity when singular. */
export function invertMatrix2d(m: Matrix2D): Matrix2D {
  const [a, b, c, d, tx, ty] = m;
  const det = a * d - b * c;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-9) return IDENTITY_MATRIX;
  return [
    d / det,
    -b / det,
    -c / det,
    a / det,
    (c * ty - d * tx) / det,
    (b * tx - a * ty) / det,
  ];
}

/** Builds a local SVG/vector affine matrix `[a, b, c, d, tx, ty]` from a clip's Transform around `(0, 0)`. */
export function transformToMatrix2d(t?: Transform): Matrix2D {
  if (!t) return IDENTITY_MATRIX;
  const tx = t.x ?? 0;
  const ty = t.y ?? 0;
  const sx = t.scaleX ?? 1;
  const sy = t.scaleY ?? 1;
  const rotRad = ((t.rotation ?? 0) * Math.PI) / 180;
  if (tx === 0 && ty === 0 && sx === 1 && sy === 1 && rotRad === 0) return IDENTITY_MATRIX;
  const cos = rotRad === 0 ? 1 : Math.cos(rotRad);
  const sin = rotRad === 0 ? 0 : Math.sin(rotRad);
  return [sx * cos, sx * sin, -sy * sin, sy * cos, tx, ty];
}

/** Extracts effective Transform from a clip, falling back to flat `x`/`y`/`rotation`/`scale` properties. */
export function effectiveClipTransform(clip: VisualClip): Transform | undefined {
  const flat = clip as {
    readonly x?: number;
    readonly y?: number;
    readonly rotation?: number;
    readonly scale?: number;
    readonly scaleX?: number;
    readonly scaleY?: number;
  };
  const hasFlat =
    flat.x !== undefined ||
    flat.y !== undefined ||
    flat.rotation !== undefined ||
    flat.scale !== undefined ||
    flat.scaleX !== undefined ||
    flat.scaleY !== undefined;
  if (!clip.transform && !hasFlat) return undefined;
  return {
    ...(hasFlat
      ? {
          ...(flat.x !== undefined ? { x: flat.x } : {}),
          ...(flat.y !== undefined ? { y: flat.y } : {}),
          ...(flat.rotation !== undefined ? { rotation: flat.rotation } : {}),
          ...(flat.scaleX !== undefined ? { scaleX: flat.scaleX } : flat.scale !== undefined ? { scaleX: flat.scale } : {}),
          ...(flat.scaleY !== undefined ? { scaleY: flat.scaleY } : flat.scale !== undefined ? { scaleY: flat.scale } : {}),
        }
      : {}),
    ...(clip.transform ?? {}),
  };
}

/**
 * Evaluates active visible clips for `frame` across folder hierarchies, visibility/mute/solo flags,
 * track time cadence, keyframes, parentId rig matrices, and `camera2d` parallax in Z-order.
 */
export function resolveRenderableFrameClips(
  composition: Composition,
  frame: number,
  viewportWidth = composition.width || 1920,
  viewportHeight = composition.height || 1080,
  conversion?: FrameConversion,
  session?: RenderSession,
): ResolvedFrameClip[] {
  const legacyClips = (composition as unknown as { readonly clips?: readonly Clip[] }).clips;
  const tracks =
    composition.rootTimeline?.tracks && composition.rootTimeline.tracks.length > 0
      ? composition.rootTimeline.tracks
      : legacyClips && legacyClips.length > 0
        ? ([{ id: "default", name: "default", kind: "visual", clips: legacyClips }] as Composition["rootTimeline"]["tracks"])
        : [];
  if (tracks.length === 0) return [];
  const conv = conversion ?? compositionConversion(composition);
  const graph = buildHierarchy(tracks);
  const activeClips: VisualClip[] = [];
  const trackByClip = new Map<VisualClip, number>();
  const keyByClip = new Map<VisualClip, string>();
  const trackOpacityByClip = new Map<VisualClip, number>();

  const visitTrack = (node: TrackNode, inheritedOpacity: number): void => {
    if (shouldSkipTrackOutput(graph, node, false)) return;
    const tOp = typeof node.track.opacity === "number" ? node.track.opacity : 1;
    const combinedOpacity = inheritedOpacity * tOp;
    if (node.track.kind === "folder") {
      for (const child of node.children) visitTrack(child, combinedOpacity);
      return;
    }
    const trackFrame = resolveTrackEffectiveFrame(frame, node.track, conv);
    if (trackFrame === null) return;
    const ordered = node.track.clips
      .map((clip, order) => ({ clip, order, span: computeClipSpan(clip as Clip, conv) }))
      .filter((e) => e.span.startFrames <= trackFrame && trackFrame < e.span.endFrames)
      .sort((a, b) => a.span.startFrames - b.span.startFrames || a.order - b.order);
    for (const { clip, order } of ordered) {
      const vc = clip as VisualClip;
      if (vc.muted === true || vc.type === "camera2d") continue;
      activeClips.push(vc);
      trackByClip.set(vc, node.index);
      keyByClip.set(vc, `${node.index}:${order}`);
      trackOpacityByClip.set(vc, combinedOpacity);
    }
  };

  for (const root of graph.roots) visitTrack(root, 1);
  if (activeClips.length === 0) return [];

  const allVisual = session ? getCompositionVisualClips(composition, session) : collectCompositionVisualClips(composition);
  const prepared = preparePlannedClipInputs(
    activeClips,
    trackByClip,
    tracks,
    {
      frame,
      composition,
      conversion: conv,
      width: viewportWidth,
      height: viewportHeight,
    },
    allVisual,
  );

  return prepared.map((entry) => {
    const trackOpacity = trackOpacityByClip.get(entry.rawClip) ?? 1;
    const clipOpacity = typeof entry.activeClip.opacity === "number" ? entry.activeClip.opacity : 1;
    return {
      nodeKey: keyByClip.get(entry.rawClip) ?? `${entry.trackIndex}`,
      rawClip: entry.rawClip,
      activeClip: entry.activeClip,
      trackIndex: entry.trackIndex,
      trackOpacity,
      opacity: clipOpacity * trackOpacity,
      ...(entry.ancestorMatrix ? { ancestorMatrix: entry.ancestorMatrix } : {}),
      ...(entry.cameraMatrix ? { cameraMatrix: entry.cameraMatrix } : {}),
      ...(entry.effectiveFrame !== undefined ? { effectiveFrame: entry.effectiveFrame } : {}),
      ...(entry.trackFrame !== undefined ? { trackFrame: entry.trackFrame } : {}),
    };
  });
}

/**
 * Builds an isolated Composition preserving ancestor/group world transform, `trackOpacity`,
 * and time alignment for rasterizing a single non-vector leaf in SVG or Hybrid PDF export.
 */
export function buildScopedRasterComposition(
  composition: Composition,
  leafClip: VisualClip,
  ancestorMatrix: Matrix2D,
  trackOpacity: number,
): Composition {
  const { keyframes: _kf, morphKeyframes: _mk, parentId: _pid, ...cleanLeaf } = leafClip as VisualClip & {
    readonly keyframes?: unknown;
    readonly morphKeyframes?: unknown;
  };
  void _kf;
  void _mk;
  void _pid;
  const leafNode = { ...cleanLeaf, muted: false } as VisualClip;
  const needsWrapper = ancestorMatrix !== IDENTITY_MATRIX || trackOpacity !== 1;
  const rawDur = typeof composition.duration === "number" && Number.isFinite(composition.duration) ? composition.duration : 30;
  const wrappedClip: VisualClip = needsWrapper
    ? {
        type: "group",
        children: [leafNode],
        start: 0,
        duration: Math.max(0.001, rawDur),
        opacity: trackOpacity,
        ...(ancestorMatrix !== IDENTITY_MATRIX
          ? {
              transform: {
                ...decomposeMatrix2d(ancestorMatrix),
                anchor: "top-left",
                pivot: { x: 0, y: 0 },
              },
            }
          : {}),
      }
    : leafNode;

  return {
    ...composition,
    background: "#00000000",
    rootTimeline: {
      tracks: [{ id: "isolated", name: "isolated", kind: "visual", clips: [wrappedClip] }],
    },
  };
}

/** Multiplies parent and local affine matrices while preserving `IDENTITY_MATRIX` reference equality. */
export function concatAncestorMatrix(parent: Matrix2D, local: Matrix2D): Matrix2D {
  if (parent === IDENTITY_MATRIX) return local;
  if (local === IDENTITY_MATRIX) return parent;
  return multiplyMatrices(parent, local);
}
