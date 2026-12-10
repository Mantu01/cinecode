import { composition, model3d, timeline, track } from "cinecode/core";
import { buildGamingDeskScene3d } from "../scene/assemble-scene.ts";
import { getCameraPreset } from "../scene/cameras.ts";

export function createViewTimeline(viewId: string, duration = 3) {
  const preset = getCameraPreset(viewId);
  return composition({
    name: viewId,
    width: 3840,
    height: 2160,
    fps: 30,
    duration,
    background: "#06080f",
    rootTimeline: timeline(
      [
        track(`view-${viewId}`, [
          model3d("procedural://scene3d", {
            name: `render-${viewId}`,
            start: 0,
            duration,
            width: 3840,
            height: 2160,
            scene3d: buildGamingDeskScene3d(viewId),
            camera: {
              position: preset.position,
              target: preset.target,
              fov: (preset.fovDegrees * Math.PI) / 180,
              near: 0.05,
              far: 45,
            },
          }),
        ]),
      ],
      { name: viewId, duration },
    ),
  });
}
