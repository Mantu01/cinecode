import { Camera, createOrbitCamera } from "cinecode/renderer";
import type { CameraViewPreset } from "./types.ts";

export const CAMERA_VIEW_PRESETS: readonly CameraViewPreset[] = [
  {
    id: "front-perspective",
    label: "Front Perspective",
    description: "Hero 3/4 view of L-shaped desk, dual 32\" curved monitors, peripherals, chair, and PC glass",
    position: [-0.98, 1.66, 2.42],
    target: [0.02, 0.8, 0.22],
    fovDegrees: 40,
  },
  {
    id: "side-view",
    label: "Side View",
    description: "Architectural profile showing monitor arms, walnut desk slab, chair ergonomics, and PC tower",
    position: [-2.45, 1.05, 0.38],
    target: [0.05, 0.76, 0.24],
    fovDegrees: 36,
  },
  {
    id: "rear-view",
    label: "Rear View",
    description: "Rear angle showcasing cable tray, articulated monitor arms, rear monitor RGB, and LED glow",
    position: [0.46, 1.44, -2.08],
    target: [-0.04, 0.78, 0.16],
    fovDegrees: 38,
  },
  {
    id: "top-view",
    label: "Top View",
    description: "Overhead layout of L-desk, dual curved screens, mechanical keyboard, mouse, speakers, and PC",
    position: [-0.02, 3.16, 0.42],
    target: [-0.02, 0.72, 0.3],
    fovDegrees: 40,
  },
  {
    id: "pc-interior",
    label: "PC Interior",
    description: "Close-up through tempered glass showing 3 RGB cooling fans, AIO cooler, RAM, and RTX GPU",
    position: [0.06, 1.03, 0.6],
    target: [0.75, 1.0, 0.68],
    fovDegrees: 38,
  },
];

export function getCameraPreset(id: string): CameraViewPreset {
  return CAMERA_VIEW_PRESETS.find((v) => v.id === id) ?? CAMERA_VIEW_PRESETS[0]!;
}

export function createCinecodeCameraForView(
  preset: CameraViewPreset,
  aspect = 16 / 9,
  orbitOffset?: { readonly theta?: number; readonly phi?: number; readonly zoom?: number },
): Camera {
  if (!orbitOffset || (orbitOffset.theta === undefined && orbitOffset.phi === undefined && orbitOffset.zoom === undefined)) {
    return new Camera({
      position: preset.position,
      target: preset.target,
      aspect,
      projection: {
        kind: "perspective",
        fovDegrees: preset.fovDegrees,
        near: 0.05,
        far: 40,
      },
    });
  }

  const dx = preset.position[0] - preset.target[0];
  const dy = preset.position[1] - preset.target[1];
  const dz = preset.position[2] - preset.target[2];
  const baseDist = Math.hypot(dx, dy, dz) || 1;
  const baseAzimuth = (Math.atan2(dx, dz) * 180) / Math.PI;
  const baseElevation = (Math.asin(Math.max(-0.99, Math.min(0.99, dy / baseDist))) * 180) / Math.PI;

  const zoom = Math.max(0.25, Math.min(4, orbitOffset.zoom ?? 1));
  const orbit = createOrbitCamera({
    target: preset.target,
    azimuthDegrees: baseAzimuth + ((orbitOffset.theta ?? 0) * 180) / Math.PI,
    elevationDegrees: baseElevation + ((orbitOffset.phi ?? 0) * 180) / Math.PI,
    distance: baseDist / zoom,
    aspect,
    projection: {
      kind: "perspective",
      fovDegrees: preset.fovDegrees,
      near: 0.05,
      far: 40,
    },
  });

  return orbit;
}
