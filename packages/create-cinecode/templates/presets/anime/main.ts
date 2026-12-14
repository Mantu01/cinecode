import { compose, solid, cel, camera2d, shape, text } from "cinecode";

export default compose(
  { name: "{{PROJECT_NAME}}", size: "{{WIDTH}}x{{HEIGHT}}", fps: {{FPS}}, duration: "4s" },
  [
    solid("#0b1021"),
    camera2d({ zoom: 1.06, x: 0, y: 0, priority: 1 }),
    shape("ellipse", { width: 420, height: 420, fill: "#1e293b", anchor: "center" }),
    cel({
      playMode: "loop",
      width: 320,
      height: 320,
      anchor: "center",
      frames: [
        {
          kind: "svg",
          hold: 4,
          content: '<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg"><circle cx="100" cy="100" r="64" fill="#f43f5e"/><circle cx="80" cy="88" r="8" fill="#0f172a"/><circle cx="120" cy="88" r="8" fill="#0f172a"/></svg>',
        },
        {
          kind: "svg",
          hold: 4,
          content: '<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg"><circle cx="100" cy="92" r="64" fill="#fb7185"/><circle cx="80" cy="82" r="8" fill="#0f172a"/><circle cx="120" cy="82" r="8" fill="#0f172a"/></svg>',
        },
      ],
    }),
    text("Anime Cut 01", { fontSize: 48, color: "#f8fafc", anchor: "bottom", margin: 72 }),
  ],
);
