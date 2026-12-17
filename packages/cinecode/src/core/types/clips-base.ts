import type { AnimatableValue } from "./animatable.js";
import type { EasingDescriptor } from "./easing.js";
import type { BlendMode, Point, Shadow, Transform, ViewAngle } from "./visual.js";

export interface TimeRange {
  readonly start?: number | string;
  readonly end?: number | string;
  readonly duration?: number | string;
}

export interface VisualProps {
  readonly start?: number | string;
  readonly end?: number | string;
  readonly duration?: number | string;
  readonly transform?: Transform;
  readonly opacity?: number;
  readonly blend?: BlendMode;
  readonly mask?: MaskProps;
  readonly matte?: MatteProps;
  readonly effects?: readonly EffectRef[];
  readonly dropShadow?: Shadow;
  readonly transitionIn?: TransitionRef;
  readonly transitionOut?: TransitionRef;
  readonly keyframes?: readonly KeyframeProp[] | KeyframeMap;
  readonly motionBlur?: boolean;
  readonly id?: string;
  readonly name?: string;
  readonly parentId?: string;
  readonly attachBone?: string;
  readonly zIndex?: number;
  readonly staticCache?: boolean;
  readonly cacheStrategy?: "static-part" | "dynamic";
  readonly blendMode?: BlendMode;
  readonly timeStep?: number;
  readonly holdFrames?: number;
  readonly timeScale?: number;
  readonly loop?: boolean | "pingpong";
  readonly muted?: boolean;
  readonly depth?: number;
  readonly angle?: ViewAngle;
  readonly parallax?: number | Point;
  readonly timeRemap?: KeyframeTrack<number>;
}

export type KeyframeTrackEntry<T = AnimatableValue> =
  | readonly [time: number | string, value: T, easing?: EasingDescriptor | string]
  | {
      readonly at?: number | string;
      readonly atFrames?: number;
      readonly value: T;
      readonly easing?: EasingDescriptor | string;
      readonly interpolation?: string;
    };

export type KeyframeTrack<T = AnimatableValue> = readonly KeyframeTrackEntry<T>[];

export type KeyframeMap = Readonly<Record<string, KeyframeTrack<unknown>>>;

export type KeyframeProp = readonly [property: string, frames: KeyframeTrack<AnimatableValue>];

export type KeyframeTuple =
  | readonly [time: number, value: AnimatableValue]
  | readonly [time: number, value: AnimatableValue, easing: EasingDescriptor];

export interface MaskProps {
  readonly kind: "shape" | "path";
  readonly shape: MaskShape;
  readonly invert?: boolean;
}

export type MaskShape =
  | {
      readonly kind: "rectangle";
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
    }
  | {
      readonly kind: "ellipse";
      readonly cx: number;
      readonly cy: number;
      readonly radiusX: number;
      readonly radiusY: number;
    }
  | { readonly kind: "path"; readonly segments: readonly PathSegment[] };

export interface MatteProps {
  readonly kind: "alpha" | "luminance" | "alpha-inverted" | "luma" | "luma-inverted";
  readonly source: string;
}

export interface PathSegment {
  readonly command: "move" | "line" | "cubic" | "quad" | "arc" | "close";
  readonly points: readonly Point[];
}

export interface EffectRef {
  readonly name: string;
  readonly enabled?: boolean;
  readonly from?: number | string;
  readonly to?: number | string;
  readonly params?: Record<string, AnimatableValue>;
  readonly keyframes?: readonly KeyframeProp[] | KeyframeMap;
}

export interface TransitionRef {
  readonly name: string;
  readonly duration?: number | string;
  readonly params?: Record<string, AnimatableValue>;
}

export interface MediaProps {
  readonly trimStart?: number | string;
  readonly trimEnd?: number | string;
  readonly speed?: number;
  readonly reverse?: boolean;
  readonly volume?: number;
  readonly muted?: boolean;
}

export interface AudioLikeProps {
  readonly trimStart?: number | string;
  readonly trimEnd?: number | string;
  readonly speed?: number;
  readonly reverse?: boolean;
  readonly loop?: boolean;
  readonly volume?: number;
  readonly fadeIn?: number | string;
  readonly fadeOut?: number | string;
  readonly pan?: number;
  readonly muted?: boolean;
  readonly position3d?: SpatialAudioPosition;
  readonly sidechainFrom?: string;
  readonly busId?: string;
  readonly timeRemap?: KeyframeTrack<number>;
}

export interface SpatialAudioPosition {
  readonly x?: number;
  readonly y?: number;
  readonly z?: number;
  readonly maxDistance?: number;
  readonly rolloffFactor?: number;
  readonly velocity?: { readonly x?: number; readonly y?: number; readonly z?: number };
}

export interface CropProps {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface VideoEditOptions {
  readonly trimStart?: number;
  readonly trimEnd?: number;
  readonly speed?: number;
  readonly crop?: CropProps;
  readonly mirror?: "horizontal" | "vertical";
  readonly fadeDuration?: number;
}
