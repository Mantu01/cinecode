import type { Vec3 } from "../engine/math.ts";
import { hash } from "../engine/math.ts";
import { LEFT_BUILDINGS, RIGHT_BUILDINGS } from "./layout.ts";

export interface TreeSpec {
  readonly x: number;
  readonly z: number;
  readonly scale: number;
  readonly seed: number;
  readonly kind: string;
}

export interface LampSpec {
  readonly x: number;
  readonly z: number;
  readonly side: number;
  readonly seed: number;
  readonly banner: boolean;
}

export interface CafeSetSpec {
  readonly x: number;
  readonly z: number;
  readonly seed: number;
  readonly umbrellaA: string;
  readonly umbrellaB: string;
}

export const TREE_X_LEFT: readonly number[] = [-41.5, -29.8, -17.6, 15.8, 27.4, 38.9, 50.2, 62.1];
export const TREE_X_RIGHT: readonly number[] = [-44.2, -31.6, -19.4, -7.2, 5.2, 17.6, 30.1, 42.5, 55.2, 67.8];

export const TREES: readonly TreeSpec[] = [
  ...TREE_X_LEFT.map((x, i) => ({ x, z: 1.78, scale: 0.92 + hash(i * 5.1 + 0.6) * 0.28, seed: 310 + i * 7.3, kind: "left" })),
  ...TREE_X_RIGHT.map((x, i) => ({ x, z: 12.72, scale: 0.96 + hash(i * 6.7 + 2.1) * 0.3, seed: 520 + i * 9.1, kind: "right" })),
];

export const LAMPS: readonly LampSpec[] = [
  { x: -35.5, z: 2.06, side: -1, seed: 11.3, banner: true },
  { x: -19.2, z: 2.06, side: -1, seed: 22.7, banner: false },
  { x: 11.6, z: 2.06, side: -1, seed: 33.9, banner: true },
  { x: 23.8, z: 2.06, side: -1, seed: 45.1, banner: false },
  { x: 35.2, z: 2.06, side: -1, seed: 56.3, banner: true },
  { x: 47.6, z: 2.06, side: -1, seed: 67.5, banner: false },
  { x: 60.1, z: 2.06, side: -1, seed: 78.7, banner: true },
  { x: -42.3, z: 12.6, side: 1, seed: 89.9, banner: false },
  { x: -28.6, z: 12.6, side: 1, seed: 91.1, banner: true },
  { x: -14.2, z: 12.6, side: 1, seed: 102.3, banner: false },
  { x: 0.2, z: 12.6, side: 1, seed: 113.5, banner: true },
  { x: 14.8, z: 12.6, side: 1, seed: 124.7, banner: false },
  { x: 29.4, z: 12.6, side: 1, seed: 135.9, banner: true },
  { x: 43.2, z: 12.6, side: 1, seed: 147.1, banner: false },
  { x: 57.8, z: 12.6, side: 1, seed: 158.3, banner: true },
];

export const BENCHES: readonly { x: number; z: number; yaw: number; seed: number }[] = [
  { x: -9.4, z: -6.42, yaw: 0, seed: 1.2 },
  { x: 6.4, z: -6.42, yaw: 0, seed: 2.4 },
  { x: 21.8, z: -6.42, yaw: 0, seed: 3.6 },
  { x: 36.2, z: -6.42, yaw: 0, seed: 4.8 },
  { x: 3.8, z: 14.15, yaw: Math.PI, seed: 6.1 },
  { x: 18.4, z: 14.15, yaw: Math.PI, seed: 7.3 },
];

export const PLANTERS: readonly { x: number; z: number; w: number; seed: number }[] = [
  { x: -5.2, z: -6.2, w: 1.5, seed: 8.1 },
  { x: 2.2, z: -6.2, w: 1.5, seed: 9.3 },
  { x: 12.6, z: -6.2, w: 1.7, seed: 10.5 },
  { x: 24.4, z: -6.2, w: 1.5, seed: 11.7 },
  { x: 31.8, z: -6.2, w: 1.5, seed: 12.9 },
  { x: 10.2, z: 14.05, w: 1.7, seed: 14.2 },
  { x: 24.6, z: 14.05, w: 1.7, seed: 15.4 },
];

const CAFE_COLORS: readonly (readonly [string, string])[] = [
  ["#f0e4cc", "#b96a4c"],
  ["#eadcc0", "#3e6e5e"],
  ["#f2e6d0", "#8a4a3a"],
];

export const CAFE_SETS: readonly CafeSetSpec[] = LEFT_BUILDINGS.filter(
  (b) => b.shop !== null && b.x0 > -16 && b.x1 < 27 && b.awning && b.id % 2 === 0,
)
  .slice(0, 3)
  .flatMap((b, i) => {
    const colors = CAFE_COLORS[i % CAFE_COLORS.length]!;
    const cx = (b.x0 + b.x1) * 0.5;
    return [
      { x: cx - 1.5, z: -6.08, seed: 20.1 + i * 7.3, umbrellaA: colors[0], umbrellaB: colors[1] },
      { x: cx + 1.55, z: -5.98, seed: 27.4 + i * 7.3, umbrellaA: colors[0], umbrellaB: colors[1] },
    ];
  });

export const BUS_SHELTER = { x: 5.4, z: 13.45, length: 4.6, seed: 91.2 } as const;
export const TRAFFIC_SIGNAL_NEAR = { x: 5.3, z: 2.03, yaw: 0 } as const;
export const TRAFFIC_SIGNAL_FAR = { x: 1.15, z: 12.55, yaw: Math.PI } as const;
export const BOLLARDS: readonly Vec3[] = [
  [1.75, 0, 2.03],
  [2.65, 0, 2.03],
  [3.55, 0, 2.03],
  [4.45, 0, 2.03],
  [5.15, 0, 2.03],
];
export const PIGEON_HOME: readonly Vec3[] = [
  [2.9, 0, -4.45],
  [3.35, 0, -4.75],
  [2.55, 0, -4.82],
  [3.7, 0, -4.32],
];

export function shopBuildingForSide(side: number, x: number): number {
  const list = side < 0 ? LEFT_BUILDINGS : RIGHT_BUILDINGS;
  return list.filter((b) => b.shop && x >= b.x0 && x <= b.x1).length;
}
