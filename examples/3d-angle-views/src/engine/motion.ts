import type { CameraState, Vec3 } from "./math.ts";
import { TAU, clamp, lerp, makeCamera, smoothstep } from "./math.ts";

export const BOY_START_X = -4.6;
export const BOY_SPEED = 1.28;
export const BOY_Z = -2.2;
export const WALK_CYCLE = 0.96;

export function boyXAt(time: number): number {
  return BOY_START_X + BOY_SPEED * time;
}

export function walkDistanceAt(time: number): number {
  return BOY_SPEED * time;
}

export function cameraAt(time: number): CameraState {
  const u = clamp(time / 10, 0, 1);
  const eased = 0.68 * u + 0.32 * (u * u * (3 - 2 * u));
  const theta = Math.PI + 0.62 + TAU * eased;
  const rx = 4.75 + 0.22 * Math.sin(TAU * u * 1.5 + 0.4);
  const rz = 3.85 + 0.16 * Math.cos(TAU * u + 0.3);
  const boyX = boyXAt(time);
  const orbitZ = BOY_Z + 0.55;
  const swayX = 0.02 * Math.sin(TAU * u * 3 + 1.2);
  const swayY = 0.014 * Math.sin(TAU * u * 5 + 0.4);
  const height = 1.45 + 0.95 * Math.pow(Math.sin(Math.PI * u), 1.15);
  const pos: Vec3 = [
    boyX + rx * Math.cos(theta) + swayX,
    height + swayY,
    orbitZ + rz * Math.sin(theta) + 0.03 * Math.cos(TAU * u * 4),
  ];
  const target: Vec3 = [boyX + 0.05, 1.03 + 0.05 * Math.sin(Math.PI * u), BOY_Z + 0.05];
  const fov = 48.5 + 1.8 * Math.sin(Math.PI * smoothstep(u));
  return makeCamera(pos, target, fov, time, u);
}

export function sunScreenPosition(cam: CameraState, sunDir: Vec3): { x: number; y: number; depth: number; visible: boolean } {
  const c = [
    sunDir[0] * cam.right[0] + sunDir[1] * cam.right[1] + sunDir[2] * cam.right[2],
    sunDir[0] * cam.up[0] + sunDir[1] * cam.up[1] + sunDir[2] * cam.up[2],
    sunDir[0] * cam.forward[0] + sunDir[1] * cam.forward[1] + sunDir[2] * cam.forward[2],
  ];
  const depth = c[2];
  if (depth <= 0.02) {
    return { x: 0, y: 0, depth, visible: false };
  }
  return {
    x: 540 + (c[0] / depth) * cam.focal,
    y: 960 - (c[1] / depth) * cam.focal,
    depth,
    visible: true,
  };
}

export function cameraFade(time: number): number {
  const fadeIn = clamp(time / 0.35, 0, 1);
  const fadeOut = clamp((9.97 - time) / 0.45, 0, 1);
  return smoothstep(fadeIn) * smoothstep(fadeOut);
}

export function lerpValue(a: number, b: number, t: number): number {
  return lerp(a, b, clamp(t, 0, 1));
}
