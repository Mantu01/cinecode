import { compose, sequence, parallel, solid, shape, text } from "cinecode";

export default compose(
  {
    name: "{{PROJECT_NAME}}",
    size: "{{WIDTH}}x{{HEIGHT}}",
    fps: {{FPS}},
    duration: "4s",
    outputs: [{ path: "./output/{{PROJECT_NAME}}.pdf", format: "pdf" }],
  },
  [
    sequence([
      parallel([
        solid("#ffffff"),
        shape("rectangle", { width: 1200, height: 12, fill: "#1d4ed8", anchor: "top" }),
        text("Page 1 — Cover", { fontSize: 64, color: "#0f172a", anchor: "center" }),
      ], { duration: "2s" }),
      parallel([
        solid("#f8fafc"),
        shape("rounded-rectangle", { width: 960, height: 420, radius: 20, fill: "#e2e8f0", anchor: "center" }),
        text("Page 2 — Summary", { fontSize: 52, color: "#0f172a", anchor: "center" }),
      ], { duration: "2s" }),
    ]),
  ],
);
