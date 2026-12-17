import type { AudioBusEffect } from "../core/types/index.js";
import { eqBandCoefficients, EQ_PRESETS, type EqBand, type EqCoefficients, type EqState } from "./eq.js";
import { fromDb, toDb } from "./metering.js";

interface BusEqFilter {
  readonly band: EqBand;
  readonly coeffs: EqCoefficients;
  readonly cascades: number;
  readonly states: EqState[][];
}

interface BusCompressorState {
  readonly thresholdDb: number;
  readonly ratio: number;
  readonly attack: number;
  readonly release: number;
  readonly makeup: number;
  readonly kneeDb: number;
  envelopeDb: number;
}

export type BusProcessor =
  | { readonly kind: "gain"; readonly gain: number }
  | { readonly kind: "eq"; readonly filters: readonly BusEqFilter[] }
  | { readonly kind: "compressor"; readonly comp: BusCompressorState };

function buildEqProcessor(effect: AudioBusEffect, sampleRate: number, channels: number): BusProcessor | null {
  const params = effect.params ?? {};
  const presetName = (effect.preset ?? params.preset) as keyof typeof EQ_PRESETS | undefined;
  const rawBands = (effect.bands ?? params.bands) as readonly EqBand[] | undefined;
  const bands = rawBands ?? (presetName ? EQ_PRESETS[presetName] : undefined);
  if (!bands || bands.length === 0) return null;

  const filters: BusEqFilter[] = [];
  for (const band of bands) {
    if (band.enabled === false) continue;
    const cascades = band.type === "low-cut" || band.type === "high-cut" ? 2 : 1;
    const states: EqState[][] = Array.from({ length: channels }, () =>
      Array.from({ length: cascades }, () => ({ s1: 0, s2: 0 })),
    );
    filters.push({
      band,
      coeffs: eqBandCoefficients(band, sampleRate),
      cascades,
      states,
    });
  }
  return filters.length > 0 ? { kind: "eq", filters } : null;
}

function buildCompressorProcessor(effect: AudioBusEffect, sampleRate: number): BusProcessor {
  const p = effect.params ?? {};
  const thresholdDb = Number(effect.thresholdDb ?? p.thresholdDb ?? -18);
  const ratio = Math.max(1, Number(effect.ratio ?? p.ratio ?? 4));
  const attackTime = Number(effect.attackTime ?? p.attackTime ?? 0.01);
  const releaseTime = Number(effect.releaseTime ?? p.releaseTime ?? 0.2);
  const makeupDb = Number(effect.makeupDb ?? p.makeupDb ?? 0);
  const kneeDb = Math.max(0, Number(effect.kneeDb ?? p.kneeDb ?? 6));
  const smooth = (sec: number): number => (sec <= 0 ? 0 : Math.exp(-1 / (sec * sampleRate)));
  return {
    kind: "compressor",
    comp: {
      thresholdDb,
      ratio,
      attack: smooth(attackTime),
      release: smooth(releaseTime),
      makeup: fromDb(makeupDb),
      kneeDb,
      envelopeDb: 0,
    },
  };
}

/** Compiles bus effect specs into stateful streaming block processors. */
export function compileBusEffects(
  effects: readonly AudioBusEffect[] | undefined,
  sampleRate: number,
  channels: number,
): BusProcessor[] {
  if (!effects || effects.length === 0) return [];
  const processors: BusProcessor[] = [];
  for (const fx of effects) {
    if (fx.type === "gain") {
      const p = fx.params ?? {};
      const db = fx.gainDb ?? fx.db ?? p.gainDb ?? p.db;
      const linear = db !== undefined ? fromDb(Number(db)) : Number(fx.gain ?? p.gain ?? 1);
      if (Number.isFinite(linear)) processors.push({ kind: "gain", gain: linear });
    } else if (fx.type === "eq") {
      const eq = buildEqProcessor(fx, sampleRate, channels);
      if (eq) processors.push(eq);
    } else if (fx.type === "compressor") {
      processors.push(buildCompressorProcessor(fx, sampleRate));
    }
  }
  return processors;
}

/** Processes interleaved audio samples in place across compiled bus effects. */
export function applyBusProcessors(
  buf: Float32Array,
  frames: number,
  channels: number,
  processors: readonly BusProcessor[],
): void {
  const span = frames * channels;
  for (const proc of processors) {
    if (proc.kind === "gain") {
      for (let i = 0; i < span; i++) buf[i] = buf[i]! * proc.gain;
      continue;
    }
    if (proc.kind === "eq") {
      for (const filter of proc.filters) {
        const { b0, b1, b2, a1, a2 } = filter.coeffs;
        for (let ch = 0; ch < channels; ch++) {
          const chStates = filter.states[ch]!;
          for (let pass = 0; pass < filter.cascades; pass++) {
            const st = chStates[pass]!;
            let s1 = st.s1;
            let s2 = st.s2;
            for (let f = 0; f < frames; f++) {
              const idx = f * channels + ch;
              const sample = buf[idx] ?? 0;
              const value = b0 * sample + s1;
              s1 = b1 * sample - a1 * value + s2;
              s2 = b2 * sample - a2 * value;
              buf[idx] = value;
            }
            st.s1 = s1;
            st.s2 = s2;
          }
        }
      }
      continue;
    }
    const c = proc.comp;
    for (let f = 0; f < frames; f++) {
      let peak = 0;
      const base = f * channels;
      for (let ch = 0; ch < channels; ch++) {
        const mag = Math.abs(buf[base + ch] ?? 0);
        if (mag > peak) peak = mag;
      }
      const inputDb = peak > 0 ? toDb(peak) : -120;
      let targetReductionDb = 0;
      if (c.kneeDb > 0 && inputDb > c.thresholdDb - c.kneeDb / 2 && inputDb < c.thresholdDb + c.kneeDb / 2) {
        const x = inputDb - c.thresholdDb + c.kneeDb / 2;
        targetReductionDb = ((1 / c.ratio - 1) * x * x) / (2 * c.kneeDb);
      } else if (inputDb >= c.thresholdDb) {
        targetReductionDb = (1 / c.ratio - 1) * (inputDb - c.thresholdDb);
      }
      const coeff = targetReductionDb < c.envelopeDb ? c.attack : c.release;
      c.envelopeDb = coeff * c.envelopeDb + (1 - coeff) * targetReductionDb;
      const gain = fromDb(c.envelopeDb) * c.makeup;
      for (let ch = 0; ch < channels; ch++) {
        buf[base + ch] = (buf[base + ch] ?? 0) * gain;
      }
    }
  }
}
