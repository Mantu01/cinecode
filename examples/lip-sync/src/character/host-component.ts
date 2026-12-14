import {
  createComponentRegistry,
  defineComponent,
  VISEME_CODES,
} from "cinecode";
import { canvasClip, track } from "cinecode/core";
import { DURATION, HEIGHT, WIDTH } from "../theme.ts";

export interface HostComponentProps {
  readonly stageWidth?: number;
  readonly stageHeight?: number;
  readonly duration?: number;
  readonly seed?: number;
}

export const lipSyncComponentRegistry = createComponentRegistry();

export const hostComponent = defineComponent<HostComponentProps>(
  "HostPresenter",
  (props) => {
    const w = props.stageWidth ?? WIDTH;
    const h = props.stageHeight ?? HEIGHT;
    const d = props.duration ?? DURATION;
    const seed = props.seed ?? 2026;
    return {
      name: "HostPresenterTimeline",
      duration: d,
      tracks: [
        track("host-rig", [
          canvasClip({
            id: "torso-rig",
            name: "host-presenter-stage",
            module: "./src/scenes/stage-entry.ts",
            exportName: "drawStudioStage",
            width: w,
            height: h,
            start: 0,
            duration: d,
            seed,
            params: {
              visemes: [...VISEME_CODES],
              characterId: "aarav",
            },
          }),
        ]),
      ],
    };
  },
  { registry: lipSyncComponentRegistry, timeScale: 1, holdFrames: 1 },
);

export default hostComponent;
