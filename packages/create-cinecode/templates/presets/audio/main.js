import { compose, track, solid, text, tts, audioVisualizer } from "cinecode";

export default compose(
  { name: "{{PROJECT_NAME}}", size: "{{WIDTH}}x{{HEIGHT}}", fps: {{FPS}}, duration: "5s" },
  [
    solid("#0f172a"),
    track("narration", [tts("Welcome to Cinecode Audio", { engine: "system" })], { kind: "audio" }),
    audioVisualizer("narration", { vizType: "bars", barCount: 32, fill: "#38bdf8", anchor: "center" }),
    text("Audio Composition", { fontSize: 48, color: "#f8fafc", anchor: "bottom", margin: 72 }),
  ],
);
