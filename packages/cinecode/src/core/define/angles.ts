import { Camera, type Vec3 } from "../../renderer/camera/rig.js";
import type { AngleName, ViewAngle } from "../types/visual.js";

export interface CameraAnglesOptions {
  readonly target?: Vec3;
  readonly distance?: number;
  readonly height?: number;
  readonly fov?: number;
  readonly aspect?: number;
  readonly near?: number;
  readonly far?: number;
}

const ANGLE_FACTORS: Readonly<Record<AngleName, readonly [number, number, number]>> = {
  front: [0, 0.15, 1],
  side: [1, 0.15, 0],
  back: [0, 0.15, -1],
  threeQuarterFront: [0.7071, 0.25, 0.7071],
  threeQuarterBack: [-0.7071, 0.25, -0.7071],
  top: [0, 1, 0.01],
};

/** Returns camera eye coordinates around a target for a named angle preset. */
export function cameraPositionForAngle(
  angle: ViewAngle,
  options: CameraAnglesOptions = {},
): { readonly position: Vec3; readonly target: Vec3 } {
  const target: Vec3 = options.target ?? [0, 0, 0];
  const d = Math.max(0.01, options.distance ?? 5);
  const h = options.height ?? 0;
  const f = ANGLE_FACTORS[angle as AngleName] ?? ANGLE_FACTORS.front;
  return {
    position: [target[0] + f[0] * d, target[1] + h + (angle === "top" ? d : f[1] * d), target[2] + f[2] * d],
    target,
  };
}

/** Builds a ready-to-use multi-angle Camera rig (`front`, `side`, `back`, `threeQuarterFront`, `threeQuarterBack`, `top`). */
export function cameraAngles(options: CameraAnglesOptions = {}): Record<AngleName, Camera> {
  const rawFov = options.fov ?? 45;
  const fovDegrees = rawFov <= Math.PI ? (rawFov * 180) / Math.PI : rawFov;
  const near = options.near ?? 0.1;
  const far = options.far ?? 1000;
  const result = {} as Record<AngleName, Camera>;
  for (const angle of Object.keys(ANGLE_FACTORS) as AngleName[]) {
    const { position, target } = cameraPositionForAngle(angle, options);
    result[angle] = new Camera({
      position,
      target,
      aspect: options.aspect,
      projection: { kind: "perspective", fovDegrees, near, far },
    });
  }
  return result;
}

/** Resolves a requested angle against available view keys, supporting `"left"` mirroring `"side"`. */
export function resolveAngleViewKey(
  availableKeys: readonly string[],
  requested: string | undefined,
): { readonly key: string | undefined; readonly autoMirror: boolean } {
  if (availableKeys.length === 0) return { key: undefined, autoMirror: false };
  const norm = requested?.trim();
  if (!norm) {
    const preferred = availableKeys.find((k) => k === "front") ?? availableKeys[0];
    return { key: preferred, autoMirror: false };
  }
  if (availableKeys.includes(norm)) return { key: norm, autoMirror: false };
  const lower = norm.toLowerCase();
  const ci = availableKeys.find((k) => k.toLowerCase() === lower);
  if (ci) return { key: ci, autoMirror: false };
  if (lower === "left") {
    const side = availableKeys.find((k) => k.toLowerCase() === "side" || k.toLowerCase() === "right");
    if (side) return { key: side, autoMirror: true };
  }
  if (lower === "right") {
    const side = availableKeys.find((k) => k.toLowerCase() === "side" || k.toLowerCase() === "left");
    if (side) return { key: side, autoMirror: side.toLowerCase() === "left" };
  }
  if (lower === "threequarter" || lower === "3/4") {
    const tq = availableKeys.find((k) => k.toLowerCase() === "threequarterfront");
    if (tq) return { key: tq, autoMirror: false };
  }
  const fallback = availableKeys.find((k) => k === "front") ?? availableKeys[0];
  return { key: fallback, autoMirror: false };
}
