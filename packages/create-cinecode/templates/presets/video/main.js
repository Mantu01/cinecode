import { compose, sequence, parallel, gradient, shape, text, crossfade } from "cinecode";

export default compose(
  { name: "{{PROJECT_NAME}}", size: "{{WIDTH}}x{{HEIGHT}}", fps: {{FPS}}, duration: "6s" },
  [
    sequence([
      parallel([
        gradient(["#0f172a", "#1e293b"], { angle: 135 }),
        text("Scene One", { fontSize: 72, color: "#f8fafc", anchor: "center" }),
      ], { duration: "3s" }),
      crossfade("0.5s"),
      parallel([
        gradient(["#1e1b4b", "#312e81"], { angle: 135 }),
        shape("rounded-rectangle", { width: 640, height: 180, radius: 24, fill: "#38bdf8", anchor: "center" }),
        text("Cinecode Video", { fontSize: 56, color: "#0f172a", anchor: "center" }),
      ], { duration: "3.5s" }),
    ]),
  ],
);
