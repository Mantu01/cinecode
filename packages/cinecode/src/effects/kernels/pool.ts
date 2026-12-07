import { recordEffectAllocation, type EffectInput } from "../engine.js";

const bytePools = new Map<string, Uint8ClampedArray>();
const floatPools = new Map<string, Float32Array>();
const intPools = new Map<string, Int32Array>();

export function getPooledByteBuffer(length: number, slot = "default"): Uint8ClampedArray {
  const key = `${slot}:${length}`;
  let buf = bytePools.get(key);
  if (!buf) {
    buf = new Uint8ClampedArray(length);
    recordEffectAllocation("buffer");
    bytePools.set(key, buf);
  }
  return buf;
}

export function getPooledFloat32Buffer(length: number, slot = "default"): Float32Array {
  const key = `${slot}:${length}`;
  let buf = floatPools.get(key);
  if (!buf) {
    buf = new Float32Array(length);
    recordEffectAllocation("buffer");
    floatPools.set(key, buf);
  }
  return buf;
}

export function getPooledInt32Buffer(length: number, slot = "default"): Int32Array {
  const key = `${slot}:${length}`;
  let buf = intPools.get(key);
  if (!buf) {
    buf = new Int32Array(length);
    recordEffectAllocation("buffer");
    intPools.set(key, buf);
  }
  return buf;
}

export function clearKernelBufferPools(): void {
  bytePools.clear();
  floatPools.clear();
  intPools.clear();
}

/** Single-readback, single-writeback wrapper for in-place pixel kernels. */
export function withFramePixels(
  input: EffectInput,
  fn: (data: Uint8ClampedArray, width: number, height: number) => void,
): void {
  if (input.width <= 0 || input.height <= 0) return;
  const imageData = input.ctx.getImageData(0, 0, input.width, input.height);
  fn(imageData.data, input.width, input.height);
  input.ctx.putImageData(imageData, 0, 0);
}
