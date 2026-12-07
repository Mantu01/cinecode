import type { MaskProps } from "../core/types/clips.js";
import type { BlendMode } from "../core/types/visual.js";
import type { AirAudioConfigSchema, AirDocument, AirNode, AirTimeValue, AirTrack } from "../ir/schema.js";
import type { z } from "zod";

export interface MediaRef {
  readonly kind: "image" | "video" | "audio" | "font" | "other";
  readonly path: string;
  readonly name: string;
}

export type MediaInput = string | MediaRef;

export interface MotionSpec {
  readonly from?: Readonly<Record<string, unknown>>;
  readonly to?: Readonly<Record<string, unknown>>;
  readonly over?: AirTimeValue;
  readonly delay?: AirTimeValue;
}

export interface KeyframeSpec {
  readonly at: AirTimeValue;
  readonly value: unknown;
  readonly easing?: string;
}

export interface EffectSpec {
  readonly name: string;
  readonly params?: Readonly<Record<string, unknown>>;
}

export interface DuckOptions {
  readonly by?: number;
  readonly threshold?: number;
  readonly ratio?: number;
  readonly attackMs?: number;
  readonly releaseMs?: number;
}

export interface ComposeOptions {
  readonly name?: string;
  readonly size?: AirDocument["size"];
  readonly fps?: number;
  readonly duration?: AirTimeValue;
  readonly defaultDuration?: AirTimeValue;
  readonly readingWpm?: number;
  readonly minTextDuration?: AirTimeValue;
  readonly markers?: Readonly<Record<string, AirTimeValue>>;
  readonly background?: string;
  readonly safeArea?: boolean;
  readonly lang?: string;
  readonly audio?: z.infer<typeof AirAudioConfigSchema>;
  readonly outputs?: AirDocument["outputs"];
}

export interface TrackOptions {
  readonly id?: string;
  readonly kind?: AirTrack["kind"];
  readonly opacity?: number;
}

export interface OverlayOptions {
  readonly at?: AirTimeValue;
  readonly for?: AirTimeValue;
  readonly track?: string;
  readonly replaceAudio?: boolean;
}

export interface SpeedRangeOptions {
  readonly from?: AirTimeValue;
  readonly to?: AirTimeValue;
}

export interface ChainableNode<T extends AirNode = AirNode> {
  readonly node: T;
  at(time: AirTimeValue): ChainableNode<T>;
  for(duration: AirTimeValue): ChainableNode<T>;
  after(ref: string): ChainableNode<T>;
  during(from: string, to: string): ChainableNode<T>;
  stagger(step: AirTimeValue): ChainableNode<T>;
  enter(motion: MotionSpec): ChainableNode<T>;
  exit(motion: MotionSpec): ChainableNode<T>;
  animate(property: string, frames: readonly KeyframeSpec[]): ChainableNode<T>;
  effect(name: string, params?: Readonly<Record<string, unknown>>): ChainableNode<T>;
  mask(mask: MaskProps): ChainableNode<T>;
  matte(source: string, kind?: "alpha" | "luminance"): ChainableNode<T>;
  blend(mode: BlendMode): ChainableNode<T>;
  opacity(value: number): ChainableNode<T>;
  position(x: number | string, y: number | string): ChainableNode<T>;
  anchor(value: "top-left" | "top" | "top-right" | "left" | "center" | "right" | "bottom-left" | "bottom" | "bottom-right"): ChainableNode<T>;
  scale(value: number): ChainableNode<T>;
  rotation(degrees: number): ChainableNode<T>;
  id(value: string): ChainableNode<T>;
  marker(name: string): ChainableNode<T>;
  volume(value: number): ChainableNode<T>;
  offset(time: AirTimeValue): ChainableNode<T>;
  trim(value: AirTimeValue | { readonly start?: AirTimeValue; readonly end?: AirTimeValue }): ChainableNode<T>;
  trim(start: AirTimeValue, end: AirTimeValue): ChainableNode<T>;
  split(at: AirTimeValue): ChainableNode<T>;
  remove(from: AirTimeValue, to: AirTimeValue): ChainableNode<T>;
  speed(factor: number, range?: SpeedRangeOptions): ChainableNode<T>;
  overlay(source: MediaInput, options?: OverlayOptions): ChainableNode<T>;
  fade(value: AirTimeValue | { readonly in?: AirTimeValue; readonly out?: AirTimeValue }): ChainableNode<T>;
  duck(source: string, options?: DuckOptions): ChainableNode<T>;
}

export interface TrackBuilderResult {
  readonly kind: "track";
  readonly id: string;
  readonly trackKind?: AirTrack["kind"];
  readonly opacity?: number;
  readonly clips: readonly AirNode[];
}

export type ComposeChild = AirNode | ChainableNode | TrackBuilderResult;
