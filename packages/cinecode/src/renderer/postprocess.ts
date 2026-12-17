import {
  clearKernelPools,
  kernelBrightness,
  kernelContrast,
  kernelHueRotate,
  kernelSaturation,
  withFramePixels,
} from "../effects/kernels/index.js";
import type { EffectInput, EffectProcessor } from "../effects/engine.js";
import { defineEffect, getData, putData } from "../effects/engine.js";

export interface BulgeParams {
  readonly strength?: number;
  readonly radius?: number;
  readonly centerX?: number;
  readonly centerY?: number;
}

export function bulge(input: EffectInput, params: BulgeParams = {}): void {
  const { width, height } = input;
  const strength = params.strength ?? 0.35;
  const radius = params.radius ?? 0.6;
  const centerX = (params.centerX ?? 0.5) * width;
  const centerY = (params.centerY ?? 0.5) * height;
  const maxDistance = Math.hypot(width, height) * radius;
  const source = getData(input);
  const target = new Uint8ClampedArray(source);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dx = x - centerX;
      const dy = y - centerY;
      const distance = Math.hypot(dx, dy);
      if (distance > maxDistance || distance === 0) continue;
      const normalized = distance / maxDistance;
      const falloff = Math.pow(1 - normalized, 2);
      const scale = 1 - strength * falloff;
      const sourceX = Math.min(width - 1, Math.max(0, Math.round(centerX + dx * scale)));
      const sourceY = Math.min(height - 1, Math.max(0, Math.round(centerY + dy * scale)));
      const sourceIndex = (sourceY * width + sourceX) * 4;
      const targetIndex = (y * width + x) * 4;
      target[targetIndex] = source[sourceIndex]!;
      target[targetIndex + 1] = source[sourceIndex + 1]!;
      target[targetIndex + 2] = source[sourceIndex + 2]!;
      target[targetIndex + 3] = source[sourceIndex + 3]!;
    }
  }
  putData(input, target);
}

export const bulgeEffect: EffectProcessor = defineEffect({
  name: "bulge",
  params: {
    strength: { default: 0.35, type: "number" },
    radius: { default: 0.6, type: "number" },
    centerX: { default: 0.5, type: "number" },
    centerY: { default: 0.5, type: "number" },
  },
  process: (input, params) => {
    bulge(input, {
      strength: params.strength as number,
      radius: params.radius as number,
      centerX: params.centerX as number,
      centerY: params.centerY as number,
    });
  },
});

export interface EffectBatchEntry {
  readonly name: string;
  readonly params: Record<string, unknown>;
  readonly priority?: number;
  readonly apply: (input: EffectInput) => void;
}

export type ColorPassKind = "brightness" | "contrast" | "saturation" | "hue-rotate";

export interface FusedColorPass {
  readonly kind: ColorPassKind;
  readonly amount: number;
}

export interface EffectBatchPlan {
  readonly fused: readonly FusedColorPass[];
  readonly spatial: readonly EffectBatchEntry[];
  readonly allocationsSaved: number;
  readonly fusedNames: readonly string[];
  readonly spatialNames: readonly string[];
}

export interface EffectBatchMetrics {
  readonly batches: number;
  readonly fusedPasses: number;
  readonly allocationsSaved: number;
  readonly durationMs: number;
}

const FUSIBLE_EFFECTS: readonly ColorPassKind[] = ["brightness", "contrast", "saturation", "hue-rotate"];

function isFusible(name: string): name is ColorPassKind {
  return (FUSIBLE_EFFECTS as readonly string[]).includes(name);
}

function numericParam(params: Record<string, unknown>, key: string, fallback: number): number {
  const value = params[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function fusedAmount(kind: ColorPassKind, params: Record<string, unknown>): number {
  switch (kind) {
    case "brightness":
      return numericParam(params, "amount", 0);
    case "contrast":
      return numericParam(params, "amount", 0);
    case "saturation":
      return numericParam(params, "amount", 1);
    case "hue-rotate":
      return numericParam(params, "degrees", 0);
  }
}

function applyFusedPasses(data: Uint8ClampedArray, passes: readonly FusedColorPass[]): void {
  for (const pass of passes) {
    switch (pass.kind) {
      case "brightness":
        kernelBrightness(data, pass.amount);
        break;
      case "contrast":
        kernelContrast(data, pass.amount);
        break;
      case "saturation":
        kernelSaturation(data, pass.amount);
        break;
      case "hue-rotate":
        kernelHueRotate(data, pass.amount);
        break;
    }
  }
}

export class EffectGraphOptimizer {
  private lastPlan: EffectBatchPlan | null = null;

  plan(entries: readonly EffectBatchEntry[]): EffectBatchPlan {
    const ordered = [...entries].sort((left, right) => (left.priority ?? 0) - (right.priority ?? 0));
    const fused: FusedColorPass[] = [];
    const fusedNames: string[] = [];
    const spatial: EffectBatchEntry[] = [];

    for (const entry of ordered) {
      if (isFusible(entry.name)) {
        fused.push({ kind: entry.name, amount: fusedAmount(entry.name, entry.params) });
        fusedNames.push(entry.name);
        continue;
      }
      spatial.push(entry);
    }

    const plan: EffectBatchPlan = {
      fused,
      spatial,
      allocationsSaved: Math.max(0, fused.length - 1),
      fusedNames,
      spatialNames: spatial.map((entry) => entry.name),
    };
    this.lastPlan = plan;
    return plan;
  }

  execute(
    input: EffectInput,
    entries: readonly EffectBatchEntry[],
    onApplied?: (entry: EffectBatchEntry) => void,
  ): EffectBatchMetrics {
    // Note: nondeterminism-allowed: batch execution duration telemetry only
    const started = Date.now();
    const plan = this.plan(entries);
    const ordered = [...entries].sort((left, right) => (left.priority ?? 0) - (right.priority ?? 0));

    let batches = 0;
    let index = 0;
    while (index < ordered.length) {
      const current = ordered[index]!;
      if (isFusible(current.name)) {
        const runEntries: EffectBatchEntry[] = [];
        const runPasses: FusedColorPass[] = [];
        while (index < ordered.length && isFusible(ordered[index]!.name)) {
          const item = ordered[index]!;
          runEntries.push(item);
          runPasses.push({ kind: item.name as ColorPassKind, amount: fusedAmount(item.name as ColorPassKind, item.params) });
          index += 1;
        }
        withFramePixels(input, (data) => {
          applyFusedPasses(data, runPasses);
        });
        for (const item of runEntries) onApplied?.(item);
        batches += 1;
        continue;
      }
      current.apply(input);
      onApplied?.(current);
      batches += 1;
      index += 1;
    }

    return {
      batches,
      fusedPasses: plan.fused.length,
      allocationsSaved: plan.allocationsSaved,
      // Note: nondeterminism-allowed: batch execution duration telemetry only
      durationMs: Date.now() - started,
    };
  }

  getLastPlan(): EffectBatchPlan | null {
    return this.lastPlan;
  }
}

export function createEffectGraphOptimizer(): EffectGraphOptimizer {
  return new EffectGraphOptimizer();
}

export function clearFusedBufferCache(): void {
  clearKernelPools();
}
