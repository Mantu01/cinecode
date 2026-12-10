import type { Mat4, Quat, Vec3 } from "./skeleton/types.js";
import type { RgbColor } from "./materials/types.js";

export interface CameraViewParams {
  readonly position?: readonly number[];
  readonly target?: readonly number[];
  readonly up?: readonly number[];
  readonly fov?: number;
  readonly near?: number;
  readonly far?: number;
}

export interface CameraAnimParams {
  readonly type: "orbit" | "dolly" | "path";
  readonly duration: number;
  readonly orbitRadius?: number;
  readonly orbitSpeed?: number;
  readonly path?: readonly { readonly x: number; readonly y: number; readonly z: number }[];
}

export function parseHexColorRgb(value: string): RgbColor {
  const hex = value.startsWith("#") ? value.slice(1) : value;
  if (hex.length === 3) {
    return [
      parseInt(hex[0]! + hex[0]!, 16) / 255,
      parseInt(hex[1]! + hex[1]!, 16) / 255,
      parseInt(hex[2]! + hex[2]!, 16) / 255,
    ];
  }
  if (hex.length >= 6) {
    return [
      parseInt(hex.slice(0, 2), 16) / 255,
      parseInt(hex.slice(2, 4), 16) / 255,
      parseInt(hex.slice(4, 6), 16) / 255,
    ];
  }
  return [1, 1, 1];
}

export function identityMatrix4(): Mat4 {
  return Float32Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
}

export function multiplyMatrices4(a: Mat4, b: Mat4): Mat4 {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c += 1) {
    for (let r = 0; r < 4; r += 1) {
      out[c * 4 + r] =
        a[r]! * b[c * 4]! +
        a[4 + r]! * b[c * 4 + 1]! +
        a[8 + r]! * b[c * 4 + 2]! +
        a[12 + r]! * b[c * 4 + 3]!;
    }
  }
  return out;
}

export function perspectiveMatrix4(fov: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1.0 / Math.tan(Math.max(0.05, fov) / 2);
  const nf = 1 / (near - far);
  const m = new Float32Array(16);
  m[0] = f / Math.max(0.001, aspect);
  m[5] = f;
  m[10] = (far + near) * nf;
  m[11] = -1;
  m[14] = 2 * far * near * nf;
  return m;
}

export function lookAtMatrix4(
  eye: readonly number[],
  center: readonly number[],
  up: readonly number[] = [0, 1, 0],
): Mat4 {
  const e0 = eye[0] ?? 0, e1 = eye[1] ?? 0, e2 = eye[2] ?? 0;
  const c0 = center[0] ?? 0, c1 = center[1] ?? 0, c2 = center[2] ?? 0;
  const u0 = up[0] ?? 0, u1 = up[1] ?? 1, u2 = up[2] ?? 0;

  let zx = e0 - c0, zy = e1 - c1, zz = e2 - c2;
  const zLen = Math.hypot(zx, zy, zz) || 1;
  zx /= zLen; zy /= zLen; zz /= zLen;

  let xx = u1 * zz - u2 * zy, xy = u2 * zx - u0 * zz, xz = u0 * zy - u1 * zx;
  const xLen = Math.hypot(xx, xy, xz);
  if (xLen < 1e-6) {
    xx = 1; xy = 0; xz = 0;
  } else {
    xx /= xLen; xy /= xLen; xz /= xLen;
  }

  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  const m = new Float32Array(16);
  m[0] = xx; m[1] = yx; m[2] = zx;
  m[4] = xy; m[5] = yy; m[6] = zy;
  m[8] = xz; m[9] = yz; m[10] = zz;
  m[12] = -(xx * e0 + xy * e1 + xz * e2);
  m[13] = -(yx * e0 + yy * e1 + yz * e2);
  m[14] = -(zx * e0 + zy * e1 + zz * e2);
  m[15] = 1;
  return m;
}

export function trsMatrix4(translation: Vec3, rotation: Quat, scale: Vec3): Mat4 {
  const [x, y, z, w] = rotation;
  const xx = x * x, yy = y * y, zz = z * z;
  const xy = x * y, xz = x * z, yz = y * z;
  const wx = w * x, wy = w * y, wz = w * z;
  const [sx, sy, sz] = scale;
  const m = new Float32Array(16);
  m[0] = (1 - 2 * (yy + zz)) * sx; m[1] = 2 * (xy + wz) * sx; m[2] = 2 * (xz - wy) * sx;
  m[4] = 2 * (xy - wz) * sy; m[5] = (1 - 2 * (xx + zz)) * sy; m[6] = 2 * (yz + wx) * sy;
  m[8] = 2 * (xz + wy) * sz; m[9] = 2 * (yz - wx) * sz; m[10] = (1 - 2 * (xx + yy)) * sz;
  m[12] = translation[0]; m[13] = translation[1]; m[14] = translation[2]; m[15] = 1;
  return m;
}

export function eulerToQuat(rx: number, ry: number, rz: number): Quat {
  const cx = Math.cos(rx * 0.5), sx = Math.sin(rx * 0.5);
  const cy = Math.cos(ry * 0.5), sy = Math.sin(ry * 0.5);
  const cz = Math.cos(rz * 0.5), sz = Math.sin(rz * 0.5);
  return [
    sx * cy * cz - cx * sy * sz,
    cx * sy * cz + sx * cy * sz,
    cx * cy * sz - sx * sy * cz,
    cx * cy * cz + sx * sy * sz,
  ];
}

export function transformPointMat4(m: Mat4, x: number, y: number, z: number): readonly [number, number, number] {
  return [
    m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
    m[1]! * x + m[5]! * y + m[9]! * z + m[13]!,
    m[2]! * x + m[6]! * y + m[10]! * z + m[14]!,
  ];
}

export function transformDirectionMat4(m: Mat4, x: number, y: number, z: number): readonly [number, number, number] {
  const nx = m[0]! * x + m[4]! * y + m[8]! * z;
  const ny = m[1]! * x + m[5]! * y + m[9]! * z;
  const nz = m[2]! * x + m[6]! * y + m[10]! * z;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

export function resolveCameraEye(
  time: number,
  camera?: CameraViewParams,
  animation?: CameraAnimParams,
): { readonly eye: readonly [number, number, number]; readonly target: readonly [number, number, number]; readonly up: readonly [number, number, number] } {
  const baseEye: readonly [number, number, number] = [camera?.position?.[0] ?? 0, camera?.position?.[1] ?? 0, camera?.position?.[2] ?? 5];
  const center: readonly [number, number, number] = [camera?.target?.[0] ?? 0, camera?.target?.[1] ?? 0, camera?.target?.[2] ?? 0];
  const up: readonly [number, number, number] = [camera?.up?.[0] ?? 0, camera?.up?.[1] ?? 1, camera?.up?.[2] ?? 0];

  if (!animation) return { eye: baseEye, target: center, up };
  if (animation.type === "orbit") {
    const angle = time * (animation.orbitSpeed ?? 0.5);
    const radius = animation.orbitRadius ?? 5;
    return { eye: [Math.cos(angle) * radius, baseEye[1], Math.sin(angle) * radius], target: center, up };
  }
  if (animation.type === "dolly") {
    const scale = Math.sin(time * 0.5) * 0.5 + 1;
    return { eye: [baseEye[0] * scale, baseEye[1] * scale, baseEye[2] * scale], target: center, up };
  }
  const path = animation.path;
  if (!path || path.length < 2) return { eye: baseEye, target: center, up };
  const dur = Math.max(0.001, animation.duration);
  const t = (time % dur) / dur;
  const idx = t * (path.length - 1);
  const i = Math.floor(idx);
  const frac = idx - i;
  const p1 = path[Math.min(i, path.length - 1)]!;
  const p2 = path[Math.min(i + 1, path.length - 1)]!;
  return {
    eye: [p1.x + (p2.x - p1.x) * frac, p1.y + (p2.y - p1.y) * frac, p1.z + (p2.z - p1.z) * frac],
    target: center,
    up,
  };
}
