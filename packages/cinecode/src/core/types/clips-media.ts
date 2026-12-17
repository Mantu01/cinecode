import type { AudioBuffer } from "../../audio/types.js";
import type { Timeline } from "./tracks.js";
import type { ColorValue, FitMode, Point, Shadow, Stroke } from "./visual.js";
import type {
  AudioLikeProps,
  CropProps,
  MediaProps,
  PathSegment,
  TimeRange,
  VideoEditOptions,
  VisualProps,
} from "./clips-base.js";
import type { Clip, VisualClip } from "./clips.js";

export interface AdjustmentClip extends VisualProps {
  readonly type: "adjustment";
  readonly width?: number;
  readonly height?: number;
  readonly scope?: "below" | "folder";
}

export interface VideoClip extends VisualProps, MediaProps {
  readonly type: "video";
  readonly src: string;
  readonly fit?: FitMode;
  readonly crop?: CropProps;
  readonly roundedCorners?: number;
  readonly width?: number;
  readonly height?: number;
  readonly preprocess?: VideoEditOptions;
}

export interface ImageClip extends VisualProps {
  readonly type: "image";
  readonly src: string;
  readonly fit?: FitMode;
  readonly crop?: CropProps;
  readonly flipped?: boolean;
  readonly roundedCorners?: number;
  /** Drawn size in composition pixels. Required — media clips have no intrinsic bounds. */
  readonly width?: number;
  readonly height?: number;
}

export interface TextClip extends VisualProps {
  readonly type: "text";
  readonly content: string;
  readonly fontFamily?: string;
  readonly fontWeight?: number | string;
  readonly fontStyle?: string;
  readonly fontSize: number;
  readonly lineHeight?: number;
  readonly letterSpacing?: number;
  readonly align?: "left" | "center" | "right";
  readonly lang?: string;
  readonly maxWidth?: number;
  readonly autoFit?: boolean;
  readonly fill?: ColorValue;
  readonly stroke?: Stroke;
  readonly shadow?: Shadow;
  readonly characterAccess?: boolean;
  readonly wordAccess?: boolean;
  readonly lineAccess?: boolean;
}

export interface ShapeMorphKeyframe {
  readonly at: number | string;
  readonly d?: string;
  readonly path?: readonly PathSegment[];
  readonly points?: readonly Point[];
  readonly easing?: import("./easing.js").EasingDescriptor | string;
}

export interface ShapeClip extends VisualProps {
  readonly type: "shape";
  readonly shapeType: ShapeType;
  readonly width?: number;
  readonly height?: number;
  readonly radius?: number;
  readonly points?: readonly Point[];
  readonly path?: readonly PathSegment[];
  readonly d?: string;
  readonly morphKeyframes?: readonly ShapeMorphKeyframe[];
  readonly fill?: ColorValue;
  readonly stroke?: Stroke;
  readonly shadow?: Shadow;
  readonly closed?: boolean;
}

export type ShapeType = "rectangle" | "rounded-rectangle" | "ellipse" | "line" | "polygon" | "path";

export interface SolidClip extends VisualProps {
  readonly type: "solid";
  readonly color: ColorValue;
  readonly width?: number;
  readonly height?: number;
}

export interface GroupBoneSpec {
  readonly name: string;
  readonly parent: string | null;
  readonly length: number;
  readonly angle: number;
  readonly minAngle?: number;
  readonly maxAngle?: number;
  readonly offset?: Point;
  readonly zIndex?: number;
}

export interface GroupClip extends VisualProps {
  readonly type: "group";
  readonly children: readonly Clip[];
  readonly compositing?: "passthrough" | "isolated";
  readonly skeleton?: readonly GroupBoneSpec[];
  readonly pose?: Readonly<Record<string, number>>;
}

export interface SceneClip extends VisualProps {
  readonly type: "scene";
  readonly ref: string;
  readonly props?: Record<string, unknown>;
  readonly timeline?: Timeline;
  readonly width?: number;
  readonly height?: number;
}

export interface ComponentClip extends VisualProps {
  readonly type: "component";
  readonly ref: string;
  readonly props?: Record<string, unknown>;
  readonly timeline?: Timeline;
  readonly views?: Readonly<Record<string, Timeline | VisualClip | readonly VisualClip[]>>;
  readonly mirrorX?: boolean;
  readonly compositing?: "passthrough" | "isolated";
}

export type AudioStemName = "vocals" | "drums" | "bass" | "other";

export interface AudioClip extends TimeRange, AudioLikeProps {
  readonly type: "audio";
  readonly name?: string;
  readonly src: string;
  readonly stem?: AudioStemName;
  readonly stemModel?: string;
  /** Inline decoded buffer (synthesized or pre-decoded audio). */
  readonly buffer?: AudioBuffer;
}

export interface SoundClip extends TimeRange, AudioLikeProps {
  readonly type: "sound";
  readonly name?: string;
  readonly ref: string;
  readonly params?: Record<string, unknown>;
}

export interface TtsClip extends TimeRange, AudioLikeProps {
  readonly type: "tts";
  readonly text: string;
  readonly voice?: string;
  readonly speed?: number;
  readonly pitch?: number;
  readonly language?: string;
  readonly engine?: "edge" | "system";
}

export interface SubtitleClip extends VisualProps {
  readonly type: "subtitle";
  readonly src?: string;
  readonly text?: string;
  readonly style?: {
    readonly fontSize?: number;
    readonly fontFamily?: string;
    readonly fillColor?: string;
    readonly strokeColor?: string;
    readonly strokeWidth?: number;
    readonly outline?: boolean;
    readonly crossfadeDuration?: number;
  };
  readonly position?: "bottom" | "top" | "custom";
  readonly customY?: number;
  readonly charReveal?: boolean;
}
