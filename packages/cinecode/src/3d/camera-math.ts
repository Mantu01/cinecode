import {
  eulerToQuat,
  fovRadians,
  identityMat4,
  lookAtMatrix4,
  mat4FromTrs,
  multiplyMat4,
  normalMatrixFromMat4,
  perspectiveMatrix4,
  transformDirectionMat4,
  transformNormalMat3,
  transformPointMat4,
} from "../shared/math3d.js";
import { parseHexColor } from "../shared/color.js";

export {
  eulerToQuat,
  fovRadians,
  identityMat4,
  lookAtMatrix4,
  mat4FromTrs,
  multiplyMat4,
  normalMatrixFromMat4,
  parseHexColor,
  perspectiveMatrix4,
  transformDirectionMat4,
  transformNormalMat3,
  transformPointMat4,
};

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
