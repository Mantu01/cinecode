import { compose, gradientMesh, svg, shape, text } from "cinecode";

export default compose(
  { name: "{{PROJECT_NAME}}", size: "{{WIDTH}}x{{HEIGHT}}", fps: {{FPS}}, duration: "4s" },
  [
    gradientMesh({
      gridCols: 2,
      gridRows: 2,
      anchors: [
        { x: 0, y: 0, color: "#0f172a" },
        { x: 1, y: 0, color: "#1d4ed8" },
        { x: 0, y: 1, color: "#312e81" },
        { x: 1, y: 1, color: "#0ea5e9" },
      ],
    }),
    svg({
      content: '<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg"><circle cx="100" cy="100" r="80" fill="none" stroke="#f8fafc" stroke-width="6"/></svg>',
      width: 320,
      height: 320,
      anchor: "center",
    }),
    shape("ellipse", { width: 120, height: 120, fill: "#38bdf8", anchor: "center" }),
    text("Graphic Poster", { fontSize: 52, color: "#f8fafc", anchor: "bottom", margin: 72 }),
  ],
);
