import { random } from "../core/random/prng.js";
import type { Canvas } from "@napi-rs/canvas";
import type { NoiseClip } from "../core/types/clips.js";
import { clamp01 } from "../shared/math.js";
import { createCanvas, createContext } from "./composite/engine.js";

const GRADIENTS_2D: readonly number[][] = [
  [1, 1], [-1, 1], [1, -1], [-1, -1],
  [1, 0], [-1, 0], [0, 1], [0, -1],
];

const GRADIENTS_3D: readonly number[][] = [
  [1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0],
  [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
  [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1],
];

const F3 = 1 / 3;
const G3 = 1 / 6;

const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a: number, b: number, t: number): number => a + t * (b - a);

function buildPermutation(seed: number, fallbackSeed: number): { perm: Uint8Array; nextRandom: () => number } {
  const source = new Uint8Array(256);
  for (let i = 0; i < 256; i++) source[i] = i;
  const rng = random((seed >>> 0) || fallbackSeed);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    const tmp = source[i]!;
    source[i] = source[j]!;
    source[j] = tmp;
  }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = source[i & 255]!;
  return { perm, nextRandom: rng.next };
}

const DEFAULT_PERLIN_PERM = buildPermutation(0, 0x2545f491).perm;

function grad2(hash: number, x: number, y: number): number {
  const g = GRADIENTS_2D[hash % GRADIENTS_2D.length]!;
  return g[0]! * x + g[1]! * y;
}

function grad3(hash: number, x: number, y: number, z: number): number {
  const g = GRADIENTS_3D[hash % GRADIENTS_3D.length]!;
  return g[0]! * x + g[1]! * y + g[2]! * z;
}

export function perlin2(x: number, y: number): number {
  const perm = DEFAULT_PERLIN_PERM;
  const xi = Math.floor(x) & 255;
  const yi = Math.floor(y) & 255;
  const xf = x - Math.floor(x);
  const yf = y - Math.floor(y);
  const u = fade(xf);
  const v = fade(yf);
  const aa = perm[perm[xi]! + yi]!;
  const ab = perm[perm[xi]! + yi + 1]!;
  const ba = perm[perm[xi + 1]! + yi]!;
  const bb = perm[perm[xi + 1]! + yi + 1]!;
  return lerp(lerp(grad2(aa, xf, yf), grad2(ba, xf - 1, yf), u), lerp(grad2(ab, xf, yf - 1), grad2(bb, xf - 1, yf - 1), u), v);
}

function perlin3With(perm: Uint8Array, x: number, y: number, z: number): number {
  const xi = Math.floor(x) & 255;
  const yi = Math.floor(y) & 255;
  const zi = Math.floor(z) & 255;
  const xf = x - Math.floor(x);
  const yf = y - Math.floor(y);
  const zf = z - Math.floor(z);
  const u = fade(xf);
  const v = fade(yf);
  const w = fade(zf);
  const aaa = perm[perm[perm[xi]! + yi]! + zi]!;
  const aba = perm[perm[perm[xi]! + yi + 1]! + zi]!;
  const aab = perm[perm[perm[xi]! + yi]! + zi + 1]!;
  const abb = perm[perm[perm[xi]! + yi + 1]! + zi + 1]!;
  const baa = perm[perm[perm[xi + 1]! + yi]! + zi]!;
  const bba = perm[perm[perm[xi + 1]! + yi + 1]! + zi]!;
  const bab = perm[perm[perm[xi + 1]! + yi]! + zi + 1]!;
  const bbb = perm[perm[perm[xi + 1]! + yi + 1]! + zi + 1]!;
  const x1 = lerp(grad3(aaa, xf, yf, zf), grad3(baa, xf - 1, yf, zf), u);
  const x2 = lerp(grad3(aba, xf, yf - 1, zf), grad3(bba, xf - 1, yf - 1, zf), u);
  const x3 = lerp(grad3(aab, xf, yf, zf - 1), grad3(bab, xf - 1, yf, zf - 1), u);
  const x4 = lerp(grad3(abb, xf, yf - 1, zf - 1), grad3(bbb, xf - 1, yf - 1, zf - 1), u);
  return lerp(lerp(x1, x2, v), lerp(x3, x4, v), w);
}

export function perlin3(x: number, y: number, z: number): number {
  return perlin3With(DEFAULT_PERLIN_PERM, x, y, z);
}

export function createPerlin3(seed: number): (x: number, y: number, z: number) => number {
  const { perm } = buildPermutation(seed, 0x2545f491);
  return (x, y, z) => perlin3With(perm, x, y, z);
}

interface SimplexState {
  readonly perm: Uint8Array;
  readonly permMod12: Uint8Array;
}

function createSimplexState(seed: number): SimplexState {
  const { perm } = buildPermutation(seed, 0x9e3779b9);
  const permMod12 = new Uint8Array(512);
  for (let i = 0; i < 512; i++) permMod12[i] = perm[i]! % 12;
  return { perm, permMod12 };
}

const DEFAULT_SIMPLEX_STATE = createSimplexState(0);

function simplexCorner(
  state: SimplexState,
  gx: number,
  gy: number,
  gz: number,
  px: number,
  py: number,
  pz: number,
): number {
  let t = 0.6 - px * px - py * py - pz * pz;
  if (t <= 0) return 0;
  const gi = state.permMod12[gx + state.perm[gy + state.perm[gz]!]!]!;
  t *= t;
  const g = GRADIENTS_3D[gi]!;
  return t * t * (g[0]! * px + g[1]! * py + g[2]! * pz);
}

function simplex3With(state: SimplexState, x: number, y: number, z: number): number {
  const s = (x + y + z) * F3;
  const i = Math.floor(x + s);
  const j = Math.floor(y + s);
  const k = Math.floor(z + s);
  const t = (i + j + k) * G3;
  const x0 = x - (i - t);
  const y0 = y - (j - t);
  const z0 = z - (k - t);
  let i1: number, j1: number, k1: number, i2: number, j2: number, k2: number;
  if (x0 >= y0) {
    if (y0 >= z0) {
      i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0;
    } else if (x0 >= z0) {
      i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1;
    } else {
      i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1;
    }
  } else if (y0 < z0) {
    i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1;
  } else if (x0 < z0) {
    i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1;
  } else {
    i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0;
  }
  const ii = i & 255;
  const jj = j & 255;
  const kk = k & 255;
  const n =
    simplexCorner(state, ii, jj, kk, x0, y0, z0) +
    simplexCorner(state, ii + i1, jj + j1, kk + k1, x0 - i1 + G3, y0 - j1 + G3, z0 - k1 + G3) +
    simplexCorner(state, ii + i2, jj + j2, kk + k2, x0 - i2 + 2 * G3, y0 - j2 + 2 * G3, z0 - k2 + 2 * G3) +
    simplexCorner(state, ii + 1, jj + 1, kk + 1, x0 - 1 + 3 * G3, y0 - 1 + 3 * G3, z0 - 1 + 3 * G3);
  return 32 * n;
}

export function simplex3(x: number, y: number, z: number): number {
  return simplex3With(DEFAULT_SIMPLEX_STATE, x, y, z);
}

export function simplex2(x: number, y: number): number {
  return simplex3(x, y, 0);
}

export function createSimplex3(seed: number): (x: number, y: number, z: number) => number {
  const state = createSimplexState(seed);
  return (x, y, z) => simplex3With(state, x, y, z);
}

interface ValueState {
  readonly perm: Uint8Array;
  readonly values: Float32Array;
}

function createValueState(seed: number): ValueState {
  const { perm, nextRandom } = buildPermutation(seed, 0x68e31da4);
  const values = new Float32Array(256);
  for (let i = 0; i < 256; i++) values[i] = nextRandom();
  return { perm, values };
}

const DEFAULT_VALUE_STATE = createValueState(0);

function value3With(state: ValueState, x: number, y: number, z: number): number {
  const sample = (i: number, j: number, k: number): number =>
    state.values[state.perm[state.perm[state.perm[i & 255]! + (j & 255)]! + (k & 255)]!]!;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const u = fade(x - xi);
  const v = fade(y - yi);
  const w = fade(z - zi);
  const x00 = lerp(sample(xi, yi, zi), sample(xi + 1, yi, zi), u);
  const x10 = lerp(sample(xi, yi + 1, zi), sample(xi + 1, yi + 1, zi), u);
  const x01 = lerp(sample(xi, yi, zi + 1), sample(xi + 1, yi, zi + 1), u);
  const x11 = lerp(sample(xi, yi + 1, zi + 1), sample(xi + 1, yi + 1, zi + 1), u);
  return lerp(lerp(x00, x10, v), lerp(x01, x11, v), w) * 2 - 1;
}

export function value2(x: number, y: number): number {
  return value3(x, y, 0);
}

export function value3(x: number, y: number, z: number): number {
  return value3With(DEFAULT_VALUE_STATE, x, y, z);
}

export function createValue3(seed: number): (x: number, y: number, z: number) => number {
  const state = createValueState(seed);
  return (x, y, z) => value3With(state, x, y, z);
}

export type NoiseKind = NoiseClip["params"]["kind"];
export type NoiseOutputType = NonNullable<NoiseClip["params"]["outputType"]>;

export interface NoiseTextureParams {
  readonly kind: NoiseKind;
  readonly dimensions: 2 | 3;
  readonly scale: number;
  readonly offsetX?: number;
  readonly offsetY?: number;
  readonly animationSpeed?: number;
  readonly seed?: number;
  readonly outputType?: NoiseOutputType;
  readonly time?: number;
}

export type NoiseFillParams = Omit<NoiseClip["params"], never> & { time?: number };
type NoiseFunction = (x: number, y: number, z: number) => number;
const noiseFunctionCache = new Map<string, NoiseFunction>();

export function noiseFunction(kind: NoiseKind, seed: number): NoiseFunction {
  const key = `${kind}:${seed}`;
  let fn = noiseFunctionCache.get(key);
  if (fn === undefined) {
    if (kind === "perlin") fn = seed === 0 ? perlin3 : createPerlin3(seed);
    else if (kind === "value") fn = seed === 0 ? value3 : createValue3(seed);
    else fn = seed === 0 ? simplex3 : createSimplex3(seed);
    noiseFunctionCache.set(key, fn);
  }
  return fn;
}

export function sampleNoiseAt(nx: number, ny: number, nz: number, kind: NoiseKind, seed: number): number {
  return noiseFunction(kind, seed)(nx, ny, nz);
}

export function makeNoiseFill(params: NoiseFillParams, width: number, height: number, time = 0): Canvas {
  return noiseTexture(width, height, { ...params, time });
}

export function noiseTexture(width: number, height: number, params: NoiseTextureParams): Canvas {
  const canvas = createCanvas(width, height);
  const ctx = createContext(canvas);
  const image = ctx.createImageData(width, height);
  const data = image.data;
  const scale = params.scale > 0 ? params.scale : 1;
  const offsetX = params.offsetX ?? 0;
  const offsetY = params.offsetY ?? 0;
  const sampleZ = params.dimensions === 2 ? 0 : (params.time ?? 0) * (params.animationSpeed ?? 0);
  const outputType = params.outputType ?? "luminance";
  const noise = noiseFunction(params.kind, params.seed ?? 0);

  for (let y = 0; y < height; y += 1) {
    const ny = y / scale + offsetY;
    for (let x = 0; x < width; x += 1) {
      const nx = x / scale + offsetX;
      const index = (y * width + x) * 4;
      if (outputType === "luminance") {
        const level = Math.round(clamp01((noise(nx, ny, sampleZ) + 1) / 2) * 255);
        data[index] = level;
        data[index + 1] = level;
        data[index + 2] = level;
        data[index + 3] = 255;
      } else {
        data[index] = Math.round(clamp01((noise(nx, ny, sampleZ) + 1) / 2) * 255);
        data[index + 1] = Math.round(clamp01((noise(nx + 128.5, ny, sampleZ) + 1) / 2) * 255);
        data[index + 2] = Math.round(clamp01((noise(nx, ny + 128.5, sampleZ) + 1) / 2) * 255);
        data[index + 3] = outputType === "rgba" ? Math.round(clamp01((noise(nx, ny, sampleZ + 256.5) + 1) / 2) * 255) : 255;
      }
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}
