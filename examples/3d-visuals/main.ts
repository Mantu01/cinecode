import { defineMain } from "cinecode";

export default defineMain({
  scenes: [
    { id: "front-perspective", name: "Front Perspective", file: "./src/scenes/front-perspective.ts", duration: 3 },
    { id: "side-view", name: "Side View", file: "./src/scenes/side-view.ts", duration: 3 },
    { id: "rear-view", name: "Rear View", file: "./src/scenes/rear-view.ts", duration: 3 },
    { id: "top-view", name: "Top View", file: "./src/scenes/top-view.ts", duration: 3 },
    { id: "pc-interior", name: "PC Interior Close-Up", file: "./src/scenes/pc-interior.ts", duration: 3 },
  ],
  timelines: [
    {
      id: "main",
      name: "Gaming Desk 3D Showcase",
      sceneRefs: ["front-perspective", "side-view", "rear-view", "top-view", "pc-interior"],
      duration: 15,
    },
  ],
});
