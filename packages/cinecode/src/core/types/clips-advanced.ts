import type { SKRSContext2D } from "@napi-rs/canvas";
import type { Camera } from "../../renderer/camera/rig.js";
import type { ParticlePhysicsConfig } from "../../particles/types.js";
import type { MaterialSlotOverride } from "../../model-3d/materials/types.js";
import type { FitMode, Point } from "./visual.js";
import type { ColorValue, Stroke } from "./visual.js";
import type { CropProps, PathSegment, VisualProps } from "./clips-base.js";
import type { Anchor } from "./visual.js";
import type { VisualClip } from "./clips.js";

export type CameraTransitionType = "cut" | "dissolve" | "wipe";

export interface CameraSwitchEvent {
  readonly timestampSeconds: number;
  readonly targetCameraId: string;
  readonly transitionType: CameraTransitionType;
  readonly transitionDurationSeconds?: number;
}

export interface MultiCameraClip extends VisualProps {
  readonly type: "multiCamera";
  readonly src: string;
  readonly cameras: Record<string, Camera>;
  readonly switches?: readonly CameraSwitchEvent[];
  readonly defaultCameraId?: string;
  readonly width?: number;
  readonly height?: number;
  readonly background?: string;
  readonly lighting?: Model3dLighting;
  readonly materialOverrides?: readonly MaterialSlotOverride[];
  readonly animation?: {
    readonly clipName?: string;
    readonly speed?: number;
    readonly loop?: boolean;
  };
  readonly wipeDirection?: "left" | "right" | "up" | "down";
}

export interface Model3dClip extends VisualProps {
  readonly type: "model3d";
  readonly src: string;
  readonly scene3d?: unknown;
  readonly backend?: "auto" | "software" | "webgl";
  readonly width?: number;
  readonly height?: number;
  readonly camera?: {
    readonly orbit?: boolean;
    readonly radius?: number;
    readonly speed?: number;
    readonly position?: readonly [number, number, number];
    readonly target?: readonly [number, number, number];
    readonly up?: readonly [number, number, number];
    readonly fov?: number;
    readonly near?: number;
    readonly far?: number;
  };
  readonly lighting?: Model3dLighting;
  readonly materialOverrides?: readonly MaterialSlotOverride[];
  readonly animation?: {
    readonly clipName?: string;
    readonly speed?: number;
    readonly loop?: boolean;
  };
}

export interface Model3dLighting {
  readonly ambient?: { color?: string; intensity?: number };
  readonly directional?: {
    color?: string;
    intensity?: number;
    direction?: [number, number, number];
    castShadows?: boolean;
    shadowSoftness?: number;
    shadowResolution?: number;
  };
}

export interface SvgClip extends VisualProps {
  readonly type: "svg";
  readonly src?: string;
  readonly content?: string;
  readonly width?: number;
  readonly height?: number;
}

export interface ParticleClip extends VisualProps {
  readonly type: "particle";
  readonly params: {
    readonly emitRate: number;
    readonly lifetime: number;
    readonly velocity?: number;
    readonly gravity?: number;
    readonly sizeStart: number;
    readonly sizeEnd?: number;
    readonly colorStart: string;
    readonly colorEnd?: string;
    readonly blending?: "additive" | "normal";
    readonly emitterShape?: "point" | "circle" | "rectangle";
    readonly emitterRadius?: number;
    readonly emitterWidth?: number;
    readonly emitterHeight?: number;
    readonly physics?: ParticlePhysicsConfig;
    readonly debug?: boolean;
  };
  readonly seed?: number;
  readonly width?: number;
  readonly height?: number;
}

export interface NoiseClip extends VisualProps {
  readonly type: "noise";
  readonly params: {
    readonly kind: "simplex" | "perlin" | "value";
    readonly dimensions: 2 | 3;
    readonly scale: number;
    readonly offsetX?: number;
    readonly offsetY?: number;
    readonly animationSpeed?: number;
    readonly seed?: number;
    readonly outputType?: "luminance" | "rgb" | "rgba";
  };
  readonly width?: number;
  readonly height?: number;
}

export interface AudioVisualizerClip extends VisualProps {
  readonly type: "audioVisualizer";
  readonly trackRef: string;
  readonly vizType: "bars" | "waveform" | "radial" | "circular";
  readonly barCount?: number;
  readonly barWidth?: number;
  readonly barGap?: number;
  readonly frequencyScale?: "linear" | "logarithmic";
  readonly smoothing?: number;
  readonly fill?: string;
  readonly mirror?: boolean;
  readonly width?: number;
  readonly height?: number;
}

export interface ChromaKeyClip extends VisualProps {
  readonly type: "chromakey";
  readonly src: string;
  readonly keyColor?: string;
  readonly similarity?: number;
  readonly spillSuppress?: number;
  readonly softness?: number;
  readonly fit?: FitMode;
  readonly crop?: CropProps;
  readonly width?: number;
  readonly height?: number;
}

export interface DataVizClip extends VisualProps {
  readonly type: "dataViz";
  readonly data: readonly number[] | ReadonlyArray<{ label: string; value: number }>;
  readonly chartType: "bar" | "line" | "scatter";
  readonly xAxisLabel?: string;
  readonly yAxisLabel?: string;
  readonly colors?: readonly string[];
  readonly showValues?: boolean;
  readonly animDuration?: number;
}

export interface StickerClip extends VisualProps {
  readonly type: "sticker";
  readonly emoji: string;
  readonly size: number;
  readonly font?: string;
}

export interface GradientMeshClip extends VisualProps {
  readonly type: "gradient-mesh";
  readonly gridCols: number;
  readonly gridRows: number;
  readonly anchors: readonly { x: number; y: number; color: string }[];
  readonly width?: number;
  readonly height?: number;
}

export interface Text3dClip extends VisualProps {
  readonly type: "text3d";
  readonly content: string;
  readonly fontFamily?: string;
  readonly fontWeight?: number | string;
  readonly fontStyle?: string;
  readonly fontSize: number;
  readonly extrusionDepth?: number;
  readonly bevel?: boolean;
  readonly bevelDepth?: number;
  readonly frontColor?: string;
  readonly sideColor?: string;
  readonly backColor?: string;
  readonly rotationY?: number;
  readonly rotationX?: number;
  readonly width?: number;
  readonly height?: number;
}

export interface MeshWarpClip extends VisualProps {
  readonly type: "meshwarp";
  readonly src: string;
  readonly cols: number;
  readonly rows: number;
  readonly warpPoints?: readonly { col: number; row: number; dx: number; dy: number }[];
  readonly animated?: boolean;
  readonly width?: number;
  readonly height?: number;
}

/** Deterministic draw state passed to first-class procedural `CanvasClip` renderers. */
export interface CanvasDrawContext {
  readonly ctx: SKRSContext2D;
  readonly width: number;
  readonly height: number;
  readonly frame: number;
  readonly fps: number;
  readonly time: number;
  readonly progress: number;
  readonly seed: number;
  readonly params?: Readonly<Record<string, unknown>>;
}

/** Procedural 2D Canvas clip rendered directly without requiring a plugin effect. */
export interface CanvasClip extends VisualProps {
  readonly type: "canvas";
  readonly id?: string;
  readonly width?: number;
  readonly height?: number;
  readonly seed?: number;
  readonly draw?: (context: CanvasDrawContext) => void | Promise<void>;
  readonly module?: string;
  readonly exportName?: string;
  readonly params?: Readonly<Record<string, unknown>>;
}

export type SequenceItem =
  | { readonly kind: "image"; readonly src: string; readonly width?: number; readonly height?: number; readonly fit?: FitMode; readonly hold?: number }
  | { readonly kind: "svg"; readonly src?: string; readonly content?: string; readonly width?: number; readonly height?: number; readonly hold?: number }
  | { readonly kind: "path"; readonly d?: string; readonly segments?: readonly PathSegment[]; readonly fill?: ColorValue; readonly stroke?: Stroke; readonly width?: number; readonly height?: number; readonly hold?: number }
  | { readonly kind: "clip"; readonly clip: VisualClip; readonly hold?: number }
  | VisualClip;

export interface CelCue {
  readonly atFrame: number;
  readonly item: SequenceItem;
}

export type CelPlayMode = "once" | "loop" | "pingpong" | "manual";

/** Indexed drawing-swap cel clip supporting stepped frames, cues, or keyframed index lookup. */
export interface CelClip extends VisualProps {
  readonly type: "cel";
  readonly frames?: readonly SequenceItem[];
  readonly cues?: readonly CelCue[];
  readonly playMode?: CelPlayMode;
  readonly index?: number;
  readonly width?: number;
  readonly height?: number;
}

export type SequenceClip = CelClip;

export interface CameraShakeParams {
  readonly trauma: number;
  readonly maxOffset?: number;
  readonly maxRotation?: number;
  readonly frequency?: number;
  readonly seed?: number;
}

export interface CameraDofParams {
  readonly focusDepth?: number;
  readonly aperture?: number;
  readonly maxBlur?: number;
}

/** 2D scene camera clip driving parallax-scaled pan, zoom, rotation, follow-target tracking, DOF, and trauma shake. */
export interface Camera2DClip extends VisualProps {
  readonly type: "camera2d";
  readonly x?: number;
  readonly y?: number;
  readonly zoom?: number;
  readonly rotation?: number;
  readonly anchor?: Anchor;
  readonly pivot?: Point;
  readonly follow?: string;
  readonly followDamping?: number;
  readonly followOffset?: Point;
  readonly dof?: CameraDofParams;
  readonly shake?: CameraShakeParams;
  readonly priority?: number;
}
