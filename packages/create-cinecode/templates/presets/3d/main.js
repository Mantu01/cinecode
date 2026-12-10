import { compose, solid, text3d, particle, text } from "cinecode";

export default compose(
  { name: "{{PROJECT_NAME}}", size: "{{WIDTH}}x{{HEIGHT}}", fps: {{FPS}}, duration: "5s" },
  [
    solid("#090d16"),
    particle({ emitRate: 24, lifetime: 2.5, sizeStart: 6, colorStart: "#38bdf8", colorEnd: "#818cf8" }, { seed: 42 }),
    text3d("CINECODE 3D", { fontSize: 84, extrusionDepth: 18, bevel: true, frontColor: "#f8fafc", sideColor: "#38bdf8", rotationY: 0.25, anchor: "center" }),
    text("Real-time 3D Scene", { fontSize: 32, color: "#94a3b8", anchor: "bottom", margin: 64 }),
  ],
);
