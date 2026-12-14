import {
  audioVisualizerClip,
  camera2d,
  canvasClip,
  celClip,
  chromaKeyClip,
  dataVizClip,
  gradientMeshClip,
  meshWarpClip,
  model3d,
  multiCameraClip,
  noiseClip,
  particleClip,
  sound,
  stickerClip,
  subtitleClip,
  svgClip,
  text3dClip,
  ttsClip,
} from "../core/index.js";
import type { CanvasDrawContext, Clip, ComponentClip, EffectRef, Timeline, TransitionRef, VisualClip, VisualProps } from "../core/types/index.js";
import type { ComponentRegistry } from "../core/define/component-registry.js";
import { expandComponentClip, listComponentDefs } from "../core/define/component-expand.js";
import { createError, ErrorCode } from "../errors/index.js";
import type { AirLeafNode, AirNode } from "./schema.js";
export {
  lowerAirMarkers,
  lowerAirTrackList,
  lowerEffects,
  lowerTimeRemap,
  resolveAirSeconds,
  type LowerableEffectRef,
} from "./lower-shared.js";

export type LeafCommon = VisualProps & {
  readonly start: number;
  readonly duration: number;
  readonly opacity?: number;
  readonly x?: number;
  readonly y?: number;
  readonly scale?: number;
  readonly rotation?: number;
  readonly blend?: VisualProps["blend"];
  readonly mask?: VisualProps["mask"];
  readonly matte?: VisualProps["matte"];
  readonly effects?: readonly EffectRef[];
  readonly transitionIn?: TransitionRef;
  readonly transitionOut?: TransitionRef;
};

function lowerCelSequenceItem(entry: unknown, lowerItem?: (node: AirNode) => VisualClip | null): unknown {
  let raw = entry;
  if (raw && typeof raw === "object" && "node" in raw && "for" in raw) {
    raw = (raw as { readonly node: unknown }).node;
  }
  if (
    lowerItem &&
    raw &&
    typeof raw === "object" &&
    "type" in raw &&
    typeof (raw as { type: unknown }).type === "string" &&
    !("kind" in raw) &&
    typeof (raw as { start?: unknown }).start !== "number"
  ) {
    return lowerItem(raw as AirNode) ?? raw;
  }
  return raw;
}

/** Lowers advanced procedural, 3D, vector, and audio AIR leaf nodes into Core clips. */
export function lowerAdvancedLeaf(
  node: AirLeafNode,
  common: LeafCommon,
  timing: { readonly start: number; readonly duration: number },
  compileOptions?: { readonly componentRegistry?: ComponentRegistry },
  fps = 30,
  totalDuration?: number,
  lowerItem?: (child: AirNode) => VisualClip | null,
): Clip | null {
  switch (node.type) {
    case "canvas":
      return canvasClip({
        ...common,
        ...(node.id ? { id: node.id } : {}),
        ...(typeof node.width === "number" ? { width: node.width } : {}),
        ...(typeof node.height === "number" ? { height: node.height } : {}),
        ...(node.seed !== undefined ? { seed: node.seed } : {}),
        ...(typeof node.draw === "function" ? { draw: node.draw as (ctx: CanvasDrawContext) => void | Promise<void> } : {}),
        ...(node.module ? { module: node.module } : {}),
        ...(node.exportName ? { exportName: node.exportName } : {}),
        ...(node.params ? { params: node.params } : {}),
      });
    case "model3d":
      return model3d(node.src, {
        ...common,
        ...(node.scene3d !== undefined ? { scene3d: node.scene3d } : {}),
        ...(node.backend !== undefined ? { backend: node.backend } : {}),
        ...(typeof node.width === "number" ? { width: node.width } : {}),
        ...(typeof node.height === "number" ? { height: node.height } : {}),
        ...(node.camera ? { camera: node.camera } : {}),
        ...(node.lighting ? { lighting: node.lighting } : {}),
        ...(node.materialOverrides ? { materialOverrides: node.materialOverrides } : {}),
        ...(node.animation ? { animation: node.animation } : {}),
      });
    case "multiCamera":
      return multiCameraClip({
        ...common,
        src: node.src,
        cameras: node.cameras as never,
        ...(node.switches ? { switches: node.switches } : {}),
        ...(node.defaultCameraId ? { defaultCameraId: node.defaultCameraId } : {}),
        ...(typeof node.width === "number" ? { width: node.width } : {}),
        ...(typeof node.height === "number" ? { height: node.height } : {}),
        ...(node.background ? { background: node.background } : {}),
        ...(node.lighting ? { lighting: node.lighting } : {}),
        ...(node.materialOverrides ? { materialOverrides: node.materialOverrides } : {}),
        ...(node.animation ? { animation: node.animation } : {}),
        ...(node.wipeDirection ? { wipeDirection: node.wipeDirection } : {}),
      });
    case "text3d":
      return text3dClip({
        ...common,
        content: node.content ?? node.text ?? "",
        fontSize: node.fontSize ?? 64,
        ...(node.fontFamily ? { fontFamily: node.fontFamily } : {}),
        ...(node.fontWeight !== undefined ? { fontWeight: node.fontWeight } : {}),
        ...(node.fontStyle ? { fontStyle: node.fontStyle } : {}),
        ...(node.extrusionDepth !== undefined ? { extrusionDepth: node.extrusionDepth } : {}),
        ...(node.bevel !== undefined ? { bevel: node.bevel } : {}),
        ...(node.bevelDepth !== undefined ? { bevelDepth: node.bevelDepth } : {}),
        ...(node.frontColor ? { frontColor: node.frontColor } : {}),
        ...(node.sideColor ? { sideColor: node.sideColor } : {}),
        ...(node.backColor ? { backColor: node.backColor } : {}),
        ...(node.rotationY !== undefined ? { rotationY: node.rotationY } : {}),
        ...(node.rotationX !== undefined ? { rotationX: node.rotationX } : {}),
        ...(typeof node.width === "number" ? { width: node.width } : {}),
        ...(typeof node.height === "number" ? { height: node.height } : {}),
      });
    case "svg":
      return svgClip({
        ...common,
        ...(node.src ? { src: node.src } : {}),
        ...(node.content ? { content: node.content } : {}),
        ...(typeof node.width === "number" ? { width: node.width } : {}),
        ...(typeof node.height === "number" ? { height: node.height } : {}),
      });
    case "particle":
      return particleClip(node.params, {
        ...common,
        ...(node.seed !== undefined ? { seed: node.seed } : {}),
        ...(typeof node.width === "number" ? { width: node.width } : {}),
        ...(typeof node.height === "number" ? { height: node.height } : {}),
      });
    case "noise":
      return noiseClip(node.params, {
        ...common,
        ...(typeof node.width === "number" ? { width: node.width } : {}),
        ...(typeof node.height === "number" ? { height: node.height } : {}),
      });
    case "audioVisualizer":
      return audioVisualizerClip({
        ...common,
        trackRef: node.trackRef,
        vizType: node.vizType,
        ...(node.barCount !== undefined ? { barCount: node.barCount } : {}),
        ...(node.barWidth !== undefined ? { barWidth: node.barWidth } : {}),
        ...(node.barGap !== undefined ? { barGap: node.barGap } : {}),
        ...(node.frequencyScale ? { frequencyScale: node.frequencyScale } : {}),
        ...(node.smoothing !== undefined ? { smoothing: node.smoothing } : {}),
        ...(node.fill ? { fill: node.fill } : {}),
        ...(node.mirror !== undefined ? { mirror: node.mirror } : {}),
        ...(typeof node.width === "number" ? { width: node.width } : {}),
        ...(typeof node.height === "number" ? { height: node.height } : {}),
      });
    case "dataViz":
      return dataVizClip({
        ...common,
        data: node.data as never,
        chartType: node.chartType,
        ...(node.xAxisLabel ? { xAxisLabel: node.xAxisLabel } : {}),
        ...(node.yAxisLabel ? { yAxisLabel: node.yAxisLabel } : {}),
        ...(node.colors ? { colors: node.colors } : {}),
        ...(node.showValues !== undefined ? { showValues: node.showValues } : {}),
        ...(node.animDuration !== undefined ? { animDuration: node.animDuration } : {}),
      });
    case "gradient-mesh":
      return gradientMeshClip(
        { gridCols: node.gridCols, gridRows: node.gridRows, anchors: node.anchors },
        {
          ...common,
          ...(typeof node.width === "number" ? { width: node.width } : {}),
          ...(typeof node.height === "number" ? { height: node.height } : {}),
        },
      );
    case "meshwarp":
      return meshWarpClip(
        node.src,
        { cols: node.cols, rows: node.rows },
        {
          ...common,
          ...(node.warpPoints ? { warpPoints: node.warpPoints } : {}),
          ...(node.animated !== undefined ? { animated: node.animated } : {}),
          ...(typeof node.width === "number" ? { width: node.width } : {}),
          ...(typeof node.height === "number" ? { height: node.height } : {}),
        },
      );
    case "sticker":
      return stickerClip(node.emoji, node.size, {
        ...common,
        ...(node.font ? { font: node.font } : {}),
      });
    case "chromakey":
      return chromaKeyClip(node.src, {
        ...common,
        ...(node.keyColor ? { keyColor: node.keyColor } : {}),
        ...(node.similarity !== undefined ? { similarity: node.similarity } : {}),
        ...(node.spillSuppress !== undefined ? { spillSuppress: node.spillSuppress } : {}),
        ...(node.softness !== undefined ? { softness: node.softness } : {}),
        ...(node.fit ? { fit: node.fit } : {}),
        ...(typeof node.width === "number" ? { width: node.width } : {}),
        ...(typeof node.height === "number" ? { height: node.height } : {}),
      });
    case "sound":
      return sound(node.ref, {
        start: timing.start,
        duration: timing.duration,
        ...(node.id ? { name: node.id } : {}),
        ...(node.volume !== undefined ? { volume: node.volume } : {}),
        ...(node.pan !== undefined ? { pan: node.pan } : {}),
        ...(node.muted !== undefined ? { muted: node.muted } : {}),
        ...(node.busId !== undefined ? { busId: node.busId } : {}),
        ...(common.timeRemap !== undefined ? { timeRemap: common.timeRemap } : {}),
        ...(node.loop !== undefined ? { loop: Boolean(node.loop) } : {}),
        ...(node.speed !== undefined ? { speed: node.speed } : {}),
        ...(node.params ? { params: node.params } : {}),
      });
    case "tts":
      return ttsClip(node.text, {
        start: timing.start,
        duration: timing.duration,
        ...(node.id ? { name: node.id } : {}),
        ...(node.voice ? { voice: node.voice } : {}),
        ...(node.speed !== undefined ? { speed: node.speed } : {}),
        ...(node.pitch !== undefined ? { pitch: node.pitch } : {}),
        ...(node.language ? { language: node.language } : {}),
        ...(node.engine ? { engine: node.engine } : {}),
        ...(node.volume !== undefined ? { volume: node.volume } : {}),
        ...(node.pan !== undefined ? { pan: node.pan } : {}),
        ...(node.muted !== undefined ? { muted: node.muted } : {}),
        ...(node.busId !== undefined ? { busId: node.busId } : {}),
        ...(common.timeRemap !== undefined ? { timeRemap: common.timeRemap } : {}),
      });
    case "subtitle":
      return subtitleClip(node.src ?? "", {
        ...common,
        ...(node.text !== undefined ? { text: node.text } : {}),
        ...(node.placement ? { position: node.placement } : {}),
        ...(node.customY !== undefined ? { customY: node.customY } : {}),
        ...(node.charReveal !== undefined ? { charReveal: node.charReveal } : {}),
      });
    case "component": {
      const compClip: ComponentClip = {
        ...common,
        type: "component",
        ref: node.ref,
        ...(node.props ? { props: node.props } : {}),
        ...(node.timeline ? { timeline: node.timeline as Timeline } : {}),
      };
      const expanded = expandComponentClip(compClip, 0, { registry: compileOptions?.componentRegistry, fps, totalDuration });
      if (!expanded) {
        throw createError(ErrorCode.CC3007, { kind: "component", id: node.ref, available: listComponentDefs(compileOptions?.componentRegistry).join(", ") || "none" });
      }
      return expanded.group;
    }
    case "cel":
      return celClip({
        ...common,
        ...(node.frames ? { frames: node.frames.map((item) => lowerCelSequenceItem(item, lowerItem)) as never } : {}),
        ...(node.cues
          ? {
              cues: node.cues.map((cue) => ({
                ...cue,
                item: lowerCelSequenceItem(cue.item, lowerItem),
              })) as never,
            }
          : {}),
        ...(node.playMode !== undefined ? { playMode: node.playMode } : {}),
        ...(node.index !== undefined ? { index: node.index } : {}),
        ...(typeof node.width === "number" ? { width: node.width } : {}),
        ...(typeof node.height === "number" ? { height: node.height } : {}),
      });
    case "camera2d":
      return camera2d({
        ...common,
        ...(node.x !== undefined ? { x: node.x } : {}),
        ...(node.y !== undefined ? { y: node.y } : {}),
        ...(node.zoom !== undefined ? { zoom: node.zoom } : {}),
        ...(node.rotation !== undefined ? { rotation: node.rotation } : {}),
        ...(node.anchor !== undefined ? { anchor: node.anchor } : {}),
        ...(node.pivot !== undefined ? { pivot: node.pivot } : {}),
        ...(node.follow !== undefined ? { follow: node.follow } : {}),
        ...(node.followDamping !== undefined ? { followDamping: node.followDamping } : {}),
        ...(node.followOffset !== undefined ? { followOffset: node.followOffset } : {}),
        ...(node.dof !== undefined ? { dof: node.dof } : {}),
        ...(node.shake !== undefined ? { shake: node.shake } : {}),
        ...(node.priority !== undefined ? { priority: node.priority } : {}),
      });
    default:
      return null;
  }
}
