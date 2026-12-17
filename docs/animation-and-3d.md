# Animation, 3-Angle Views & 3D Guide

Cinecode natively unifies 3D rendering, 2D-in-3D perspective layers, multi-angle ("3 angle" and 6-preset) component switching, skeletal rigging with IK solvers, cel animation cadence, and speech lip-sync.

## Multi-Angle Views & Horizontal Auto-Mirroring

Use `views(viewMap, opts)` or `defineComponent(..., { views, defaultAngle })` to author multiple angles (`"front"`, `"side"`, `"back"`, `"threeQuarterFront"`, `"threeQuarterBack"`, `"top"`, or custom view keys). Selecting `angle: "left"` automatically mirrors `"side"` horizontally (`scaleX: -1`) when no explicit `"left"` view is supplied:

```ts
import { compose, views, shape } from "cinecode";

export default compose({ name: "turnaround", size: [640, 360], fps: 30, duration: "2s" }, [
  views(
    {
      front: shape("rectangle", { width: 80, height: 120, fill: "#38bdf8" }),
      side: shape("rectangle", { width: 36, height: 120, fill: "#22c55e" }),
      back: shape("rectangle", { width: 80, height: 120, fill: "#f59e0b" }),
    },
    { angle: "left" },
  ).anchor("center").for("2s"),
]);
```

Use `cameraAngles(options)` to instantiate matching 3D `Camera` rigs for all 6 canonical angles (`front`, `side`, `back`, `threeQuarterFront`, `threeQuarterBack`, `top`).

## 3D PBR Scenes & 2D-in-3D Perspective

- **CPU Software PBR & WebGL2 (`cinecode/3d`):** Build procedural meshes (`scene3d`, `box3d`, `sphere3d`, `cylinder3d`, `cone3d`, `torus3d`, `plane3d`, `gridMesh`, `icosahedron`, `torusKnot`, `hyperboloidMesh`, `mobiusStrip`) or load `.glb`/`.gltf`/`.obj` via `model3d` and `multiCamera`. Supports near-plane clipping, PCSS shadows, spherical harmonics IBL, depth linearization, and SSAO.
- **2D-in-3D Plane Projection:** Set `z`, `rotateX`, `rotateY`, `rotateZ`, `scaleZ`, and `perspective` (or animate them via keyframes) on any 2D clip or group to project textured quads with perspective division directly inside 2D compositions.
- **3D Extruded Text:** `text3d("Title", { fontFamily, fontSize, extrusionDepth, bevel, frontColor, sideColor })` extrudes TrueType/OpenType glyph contours cleanly.

## Rigging, IK, Secondary Motion & Cel Cadence

```ts
import { compose, rig, bone, ink, drive, shape } from "cinecode";

export default compose({ name: "rigged-arm", size: [400, 300], fps: 30, duration: "2s" }, [
  rig(
    [
      bone("upper", { length: 60, parts: [shape("rectangle", { width: 14, height: 60, fill: "#cbd5e1" })] }),
      bone("forearm", {
        parent: "upper",
        length: 50,
        parts: [ink([{ x: 0, y: 0 }, { x: 45, y: 0 }], { width: 8, fill: "#0f172a" })],
      }),
    ],
    [],
    {
      ikTargets: [{ upperBone: "upper", lowerBone: "forearm", target: { x: 80, y: 40 } }],
      keyframes: drive("rotation", (_t, p) => p * 20, { to: 2 }),
    },
  ).anchor("center").for("2s"),
]);
```

- **Solvers & Secondary Physics:** `limbIk`, `fabrikIk`, `springChain`, `pendulumChain`, `squashStretch`, `motionDriver` (`drive`).
- **Cel Animation:** `cel({ frames, cues, playMode, timeStep, holdFrames })` supports shooting on 1s/2s/3s (`holdFrames`) and cue-driven frame swaps.
- **Lip-Sync & Phonemes (`cinecode` / `cinecode/audio`):** `phonemes()`, `visemeMap`, `visemes`, `alignSpeech()`, `envelope()`, `visemeAt()`, and `VisemeCode` map script dialogue directly to frame-accurate mouth shapes and RMS energy curves.
