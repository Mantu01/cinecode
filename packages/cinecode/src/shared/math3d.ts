/** Shared 3D vector, quaternion, and column-major 4x4 matrix math. */

export type Mat4 = Float32Array;
export type Mat3 = Float32Array;
export type Quat = readonly [number, number, number, number];
export type Vec3 = readonly [number, number, number];

export const vec3 = {
  fromValues(x: number, y: number, z: number): Float32Array {
    return new Float32Array([x, y, z]);
  },
  length(v: ArrayLike<number>): number {
    return Math.hypot(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0);
  },
  normalize(v: ArrayLike<number>): Float32Array {
    const len = Math.hypot(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0);
    const inv = len > 0.000001 ? 1 / len : 0;
    return new Float32Array([(v[0] ?? 0) * inv, (v[1] ?? 0) * inv, (v[2] ?? 0) * inv]);
  },
  subtract(a: ArrayLike<number>, b: ArrayLike<number>): Float32Array {
    return new Float32Array([(a[0] ?? 0) - (b[0] ?? 0), (a[1] ?? 0) - (b[1] ?? 0), (a[2] ?? 0) - (b[2] ?? 0)]);
  },
  cross(a: ArrayLike<number>, b: ArrayLike<number>): Float32Array {
    const ax = a[0] ?? 0;
    const ay = a[1] ?? 0;
    const az = a[2] ?? 0;
    const bx = b[0] ?? 0;
    const by = b[1] ?? 0;
    const bz = b[2] ?? 0;
    return new Float32Array([ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx]);
  },
  dot(a: ArrayLike<number>, b: ArrayLike<number>): number {
    return (a[0] ?? 0) * (b[0] ?? 0) + (a[1] ?? 0) * (b[1] ?? 0) + (a[2] ?? 0) * (b[2] ?? 0);
  },
};

export function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function quatMultiplyTuple(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

export function quatNormalizeTuple(q: Quat): Quat {
  const length = Math.hypot(q[0], q[1], q[2], q[3]);
  if (length === 0) return [0, 0, 0, 1];
  return [q[0] / length, q[1] / length, q[2] / length, q[3] / length];
}

export function quatSlerpTuple(a: Quat, b: Quat, t: number): Quat {
  let [bx, by, bz, bw] = b;
  let cosine = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
  if (cosine < 0) {
    cosine = -cosine;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  if (cosine > 0.9995) {
    return quatNormalizeTuple([
      a[0] + (bx - a[0]) * t,
      a[1] + (by - a[1]) * t,
      a[2] + (bz - a[2]) * t,
      a[3] + (bw - a[3]) * t,
    ]);
  }
  const theta = Math.acos(cosine);
  const sinTheta = Math.sin(theta);
  const scaleA = Math.sin((1 - t) * theta) / sinTheta;
  const scaleB = Math.sin(t * theta) / sinTheta;
  return quatNormalizeTuple([
    a[0] * scaleA + bx * scaleB,
    a[1] * scaleA + by * scaleB,
    a[2] * scaleA + bz * scaleB,
    a[3] * scaleA + bw * scaleB,
  ]);
}

/** Intrinsic ZYX (extrinsic XYZ) Euler radians to quaternion `[x, y, z, w]`. */
export function eulerToQuat(rx: number, ry: number, rz: number): Quat {
  const cx = Math.cos(rx * 0.5);
  const sx = Math.sin(rx * 0.5);
  const cy = Math.cos(ry * 0.5);
  const sy = Math.sin(ry * 0.5);
  const cz = Math.cos(rz * 0.5);
  const sz = Math.sin(rz * 0.5);
  return [
    sx * cy * cz - cx * sy * sz,
    cx * sy * cz + sx * cy * sz,
    cx * cy * sz - sx * sy * cz,
    cx * cy * cz + sx * sy * sz,
  ];
}

export const quat = {
  fromValues(x: number, y: number, z: number, w: number): Float32Array {
    return new Float32Array([x, y, z, w]);
  },
  fromAxisAngle(axis: ArrayLike<number>, angleRad: number): Float32Array {
    const half = angleRad * 0.5;
    const s = Math.sin(half);
    const norm = vec3.normalize(axis);
    return new Float32Array([norm[0]! * s, norm[1]! * s, norm[2]! * s, Math.cos(half)]);
  },
  /** Intrinsic XYZ Euler radians to quaternion (used by camera rigs). */
  fromEuler(pitchRad: number, yawRad: number, rollRad: number, _order = "xyz"): Float32Array {
    const c1 = Math.cos(pitchRad * 0.5);
    const s1 = Math.sin(pitchRad * 0.5);
    const c2 = Math.cos(yawRad * 0.5);
    const s2 = Math.sin(yawRad * 0.5);
    const c3 = Math.cos(rollRad * 0.5);
    const s3 = Math.sin(rollRad * 0.5);
    return new Float32Array([
      s1 * c2 * c3 + c1 * s2 * s3,
      c1 * s2 * c3 - s1 * c2 * s3,
      c1 * c2 * s3 + s1 * s2 * c3,
      c1 * c2 * c3 - s1 * s2 * s3,
    ]);
  },
  multiply(a: ArrayLike<number>, b: ArrayLike<number>): Float32Array {
    return Float32Array.from(
      quatMultiplyTuple(
        [a[0] ?? 0, a[1] ?? 0, a[2] ?? 0, a[3] ?? 1],
        [b[0] ?? 0, b[1] ?? 0, b[2] ?? 0, b[3] ?? 1],
      ),
    );
  },
  slerp(a: ArrayLike<number>, b: ArrayLike<number>, t: number): Float32Array {
    return Float32Array.from(
      quatSlerpTuple(
        [a[0] ?? 0, a[1] ?? 0, a[2] ?? 0, a[3] ?? 1],
        [b[0] ?? 0, b[1] ?? 0, b[2] ?? 0, b[3] ?? 1],
        t,
      ),
    );
  },
  fromMat(m: ArrayLike<number>): Float32Array {
    const m00 = m[0] ?? 0;
    const m01 = m[1] ?? 0;
    const m02 = m[2] ?? 0;
    const m10 = m[4] ?? 0;
    const m11 = m[5] ?? 0;
    const m12 = m[6] ?? 0;
    const m20 = m[8] ?? 0;
    const m21 = m[9] ?? 0;
    const m22 = m[10] ?? 0;
    const trace = m00 + m11 + m22;
    if (trace > 0) {
      const s = 0.5 / Math.sqrt(trace + 1.0);
      return new Float32Array([(m12 - m21) * s, (m20 - m02) * s, (m01 - m10) * s, 0.25 / s]);
    }
    if (m00 > m11 && m00 > m22) {
      const s = 2.0 * Math.sqrt(1.0 + m00 - m11 - m22);
      return new Float32Array([0.25 * s, (m10 + m01) / s, (m20 + m02) / s, (m12 - m21) / s]);
    }
    if (m11 > m22) {
      const s = 2.0 * Math.sqrt(1.0 + m11 - m00 - m22);
      return new Float32Array([(m10 + m01) / s, 0.25 * s, (m21 + m12) / s, (m20 - m02) / s]);
    }
    const s = 2.0 * Math.sqrt(1.0 + m22 - m00 - m11);
    return new Float32Array([(m20 + m02) / s, (m21 + m12) / s, 0.25 * s, (m01 - m10) / s]);
  },
};

export function identityMat4(dst?: Float32Array): Mat4 {
  const out = dst ?? new Float32Array(16);
  out.fill(0);
  out[0] = 1;
  out[5] = 1;
  out[10] = 1;
  out[15] = 1;
  return out;
}

export function multiplyMat4(a: ArrayLike<number>, b: ArrayLike<number>, dst?: Float32Array): Mat4 {
  const out = dst ?? new Float32Array(16);
  const a00 = a[0] ?? 0; const a01 = a[1] ?? 0; const a02 = a[2] ?? 0; const a03 = a[3] ?? 0;
  const a10 = a[4] ?? 0; const a11 = a[5] ?? 0; const a12 = a[6] ?? 0; const a13 = a[7] ?? 0;
  const a20 = a[8] ?? 0; const a21 = a[9] ?? 0; const a22 = a[10] ?? 0; const a23 = a[11] ?? 0;
  const a30 = a[12] ?? 0; const a31 = a[13] ?? 0; const a32 = a[14] ?? 0; const a33 = a[15] ?? 0;

  for (let col = 0; col < 16; col += 4) {
    const b0 = b[col] ?? 0;
    const b1 = b[col + 1] ?? 0;
    const b2 = b[col + 2] ?? 0;
    const b3 = b[col + 3] ?? 0;
    out[col] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
    out[col + 1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
    out[col + 2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
    out[col + 3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
  }
  return out;
}

export function mat4FromTrs(translation: Vec3, rotation: Quat, scale: Vec3): Mat4 {
  const [x, y, z, w] = rotation;
  const xx = x * x; const yy = y * y; const zz = z * z;
  const xy = x * y; const xz = x * z; const yz = y * z;
  const wx = w * x; const wy = w * y; const wz = w * z;
  const [sx, sy, sz] = scale;
  const m = new Float32Array(16);
  m[0] = (1 - 2 * (yy + zz)) * sx;
  m[1] = 2 * (xy + wz) * sx;
  m[2] = 2 * (xz - wy) * sx;
  m[4] = 2 * (xy - wz) * sy;
  m[5] = (1 - 2 * (xx + zz)) * sy;
  m[6] = 2 * (yz + wx) * sy;
  m[8] = 2 * (xz + wy) * sz;
  m[9] = 2 * (yz - wx) * sz;
  m[10] = (1 - 2 * (xx + yy)) * sz;
  m[12] = translation[0];
  m[13] = translation[1];
  m[14] = translation[2];
  m[15] = 1;
  return m;
}

export function mat4FromQuat(rotation: Quat): Mat4 {
  return mat4FromTrs([0, 0, 0], rotation, [1, 1, 1]);
}

export function perspectiveMatrix4(fovyRad: number, aspect: number, near: number, far: number, dst?: Float32Array): Mat4 {
  const out = dst ?? new Float32Array(16);
  const f = 1.0 / Math.tan(Math.max(0.05, fovyRad) / 2);
  const nf = 1 / (near - far);
  out.fill(0);
  out[0] = f / Math.max(0.001, aspect);
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

export function perspectiveDeg(fovyDeg: number, aspect: number, near: number, far: number, dst?: Float32Array): Mat4 {
  return perspectiveMatrix4((fovyDeg * Math.PI) / 180, aspect, near, far, dst);
}

/** Converts optional FOV value in radians or degrees (> PI) to perspective radians. */
export function fovRadians(fov?: number, fallbackRad = Math.PI / 4): number {
  if (fov === undefined || !Number.isFinite(fov) || fov <= 0) return fallbackRad;
  return fov > Math.PI ? (fov * Math.PI) / 180 : fov;
}

export function orthoMatrix4(
  left: number, right: number, bottom: number, top: number, near: number, far: number, dst?: Float32Array,
): Mat4 {
  const out = dst ?? new Float32Array(16);
  const lr = 1 / (left - right);
  const bt = 1 / (bottom - top);
  const nf = 1 / (near - far);
  out.fill(0);
  out[0] = -2 * lr;
  out[5] = -2 * bt;
  out[10] = 2 * nf;
  out[12] = (left + right) * lr;
  out[13] = (top + bottom) * bt;
  out[14] = (far + near) * nf;
  out[15] = 1;
  return out;
}

export function lookAtMatrix4(
  eye: ArrayLike<number>,
  center: ArrayLike<number>,
  up: ArrayLike<number> = [0, 1, 0],
  dst?: Float32Array,
): Mat4 {
  const out = dst ?? new Float32Array(16);
  const e0 = eye[0] ?? 0; const e1 = eye[1] ?? 0; const e2 = eye[2] ?? 0;
  const c0 = center[0] ?? 0; const c1 = center[1] ?? 0; const c2 = center[2] ?? 0;
  const u0 = up[0] ?? 0; const u1 = up[1] ?? 1; const u2 = up[2] ?? 0;
  let zx = e0 - c0; let zy = e1 - c1; let zz = e2 - c2;
  const zLen = Math.hypot(zx, zy, zz) || 1;
  zx /= zLen; zy /= zLen; zz /= zLen;
  let xx = u1 * zz - u2 * zy; let xy = u2 * zx - u0 * zz; let xz = u0 * zy - u1 * zx;
  const xLen = Math.hypot(xx, xy, xz);
  if (xLen < 1e-6) {
    xx = 1; xy = 0; xz = 0;
  } else {
    xx /= xLen; xy /= xLen; xz /= xLen;
  }
  const yx = zy * xz - zz * xy; const yy = zz * xx - zx * xz; const yz = zx * xy - zy * xx;
  out.fill(0);
  out[0] = xx; out[1] = yx; out[2] = zx;
  out[4] = xy; out[5] = yy; out[6] = zy;
  out[8] = xz; out[9] = yz; out[10] = zz;
  out[12] = -(xx * e0 + xy * e1 + xz * e2);
  out[13] = -(yx * e0 + yy * e1 + yz * e2);
  out[14] = -(zx * e0 + zy * e1 + zz * e2);
  out[15] = 1;
  return out;
}

/** Computes the 3x3 inverse-transpose normal matrix (column-major) from a 4x4 model matrix. */
export function normalMatrixFromMat4(m: ArrayLike<number>, dst?: Float32Array): Mat3 {
  const out = dst ?? new Float32Array(9);
  const a00 = m[0] ?? 1; const a01 = m[1] ?? 0; const a02 = m[2] ?? 0;
  const a10 = m[4] ?? 0; const a11 = m[5] ?? 1; const a12 = m[6] ?? 0;
  const a20 = m[8] ?? 0; const a21 = m[9] ?? 0; const a22 = m[10] ?? 1;
  const c00 = a11 * a22 - a12 * a21;
  const c01 = -(a10 * a22 - a12 * a20);
  const c02 = a10 * a21 - a11 * a20;
  const det = a00 * c00 + a01 * c01 + a02 * c02;
  if (Math.abs(det) < 1e-8) {
    out[0] = a00; out[1] = a01; out[2] = a02;
    out[3] = a10; out[4] = a11; out[5] = a12;
    out[6] = a20; out[7] = a21; out[8] = a22;
    return out;
  }
  const invDet = 1 / det;
  // Note: transpose of inverse = cofactor matrix / det
  out[0] = c00 * invDet;
  out[1] = c01 * invDet;
  out[2] = c02 * invDet;
  out[3] = -(a01 * a22 - a02 * a21) * invDet;
  out[4] = (a00 * a22 - a02 * a20) * invDet;
  out[5] = -(a00 * a21 - a01 * a20) * invDet;
  out[6] = (a01 * a12 - a02 * a11) * invDet;
  out[7] = -(a00 * a12 - a02 * a10) * invDet;
  out[8] = (a00 * a11 - a01 * a10) * invDet;
  return out;
}

export function transformPointMat4(m: ArrayLike<number>, x: number, y: number, z: number): readonly [number, number, number] {
  return [
    (m[0] ?? 0) * x + (m[4] ?? 0) * y + (m[8] ?? 0) * z + (m[12] ?? 0),
    (m[1] ?? 0) * x + (m[5] ?? 0) * y + (m[9] ?? 0) * z + (m[13] ?? 0),
    (m[2] ?? 0) * x + (m[6] ?? 0) * y + (m[10] ?? 0) * z + (m[14] ?? 0),
  ];
}

export function transformDirectionMat4(m: ArrayLike<number>, x: number, y: number, z: number): readonly [number, number, number] {
  const nx = (m[0] ?? 0) * x + (m[4] ?? 0) * y + (m[8] ?? 0) * z;
  const ny = (m[1] ?? 0) * x + (m[5] ?? 0) * y + (m[9] ?? 0) * z;
  const nz = (m[2] ?? 0) * x + (m[6] ?? 0) * y + (m[10] ?? 0) * z;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

export function transformNormalMat3(n: ArrayLike<number>, x: number, y: number, z: number): readonly [number, number, number] {
  const nx = (n[0] ?? 1) * x + (n[3] ?? 0) * y + (n[6] ?? 0) * z;
  const ny = (n[1] ?? 0) * x + (n[4] ?? 1) * y + (n[7] ?? 0) * z;
  const nz = (n[2] ?? 0) * x + (n[5] ?? 0) * y + (n[8] ?? 1) * z;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

export const mat4 = {
  identity: identityMat4,
  set(
    m00: number, m01: number, m02: number, m03: number,
    m10: number, m11: number, m12: number, m13: number,
    m20: number, m21: number, m22: number, m23: number,
    m30: number, m31: number, m32: number, m33: number,
    dst?: Float32Array,
  ): Float32Array {
    const out = dst ?? new Float32Array(16);
    out[0] = m00; out[1] = m01; out[2] = m02; out[3] = m03;
    out[4] = m10; out[5] = m11; out[6] = m12; out[7] = m13;
    out[8] = m20; out[9] = m21; out[10] = m22; out[11] = m23;
    out[12] = m30; out[13] = m31; out[14] = m32; out[15] = m33;
    return out;
  },
  lookAt: lookAtMatrix4,
  perspective: perspectiveMatrix4,
  ortho: orthoMatrix4,
  multiply: multiplyMat4,
};
