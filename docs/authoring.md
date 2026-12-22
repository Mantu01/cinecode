# Declarative Authoring Guide

Cinecode provides pure compositing, animation, 3D, vector, and audio primitives (zero bundled UI widgets or opinionated templates inside the core package). Every authoring builder returns immutable AIR v1 nodes (`compose()` -> `compileAir()`).

## Composition & Containers

- `compose(options, children)` — top-level AIR document (`name`, `size`, `fps`, `duration`, `background`, `lang`, `outputs`).
- `track(id, clips, options)` — visual, audio, subtitle, or folder track (`kind`, `opacity`, `blend`, `visible`, `solo`, `muted`, `busId`, `trackMatte`, `timeStep`, `holdFrames`, `timeScale`, `depth`, `parallax`).
- Layout & grouping containers: `sequence(children, opts)`, `parallel(children, opts)`, `scene(children, opts)`, `group(children, opts)`, `stack`, `row`, `column`, `grid`.
- Reuse: `defineComponent(name, buildFn, opts)` and `component(Def, props, opts)` expand cleanly at compile time, including multi-angle `views`.

## Clip Primitives

| Category | Builders |
| --- | --- |
| Core 2D & Text | `solid`, `shape("rectangle" \| "rounded-rectangle" \| "ellipse" \| "line" \| "polygon" \| "path")`, `gradient`, `colorMesh`, `text`, `subtitles` |
| Media & Vector | `image`, `video`, `svg`, `chromaKey`, `warp`, `canvas(drawFn, opts)` |
| Procedural & Audio | `particle`, `noise`, `visualizer`, `audio`, `sound`, `tts` |
| 3D, Rigging & Anime | `model3d`, `multiCamera`, `text3d`, `views`, `rig`, `bone`, `ink`, `cel`, `camera` |
| Compositing & Transitions | `adjustment`, `transition`, `crossfade`, `wipe`, `push`, `slide`, `dissolve`, `fade`, `fadeWhite`, `iris`, `irisOpen`, `irisClose`, `zoom`, `spin`, `wipeDiagonal`, `wipeCurve` |

## Fluent Chain Methods & Keyframes

Animate persistent clips with keyframes instead of spawning per-frame clips:

```ts
import { compose, track, shape, text, crossfade, sequence } from "cinecode";

export default compose({ name: "motion-demo", size: "1080p", fps: 30, duration: "4s" }, [
  track("bg", [shape("rectangle", { width: 1920, height: 1080, fill: "#09090b" }).for("4s")]),
  track("titles", [
    sequence([
      text("Act I", { fontSize: 72, color: "#f8fafc" })
        .anchor("center")
        .animate("opacity", [{ at: 0, value: 0 }, { at: 0.4, value: 1, easing: "easeOutCubic" }])
        .for("2s"),
      crossfade("0.4s"),
      text("Act II", { fontSize: 72, color: "#38bdf8" })
        .anchor("center")
        .scale(1.1)
        .effect("bloom", { intensity: 0.35 })
        .for("2.4s"),
    ]),
  ]),
]);
```

- Timing methods: `.at(t)`, `.for(dur)`, `.after(clipId)`, `.during([t0, t1])`, `.loop(n)`, `.hold(dur)`, `.mark(label)`.
- Spatial & 3D transform methods: `.position(x, y)`, `.z(z)`, `.scale(sx, sy?)`, `.scaleZ(sz)`, `.rotate(deg)`, `.rotateX(deg)`, `.rotateY(deg)`, `.rotateZ(deg)`, `.perspective(px)`, `.anchor(name)`.
- Style & compositing methods: `.opacity(a)`, `.blend(mode)`, `.mask(spec)`, `.matte(spec)`, `.effect(name, params)`, `.enter(anim)`, `.exit(anim)`, `.motionBlur(spec)`.

## Typed Media (`cinecode:media`) & Determinism

- Place assets inside `media/` and import `import media from "cinecode:media"`. `.cinecode/types/media.d.ts` stays synced automatically; unknown identifiers fail early.
- Non-deterministic `Math.random()` inside authored source raises `CC3005`. Use `random(seed)` from `cinecode` or `cinecode/core`.
- For time values, accepted forms are `"1.5s"`, `"250ms"`, `"30f"`, `"frames(30)"`, `"MM:SS"`, `"HH:MM:SS"`, `"HH:MM:SS:FF"`, or bare numbers in seconds.

## Canvas Clip Contract

- Worker rendering uses serializable `{ module, exportName, params }`; inline `draw` closures run in-process only.
- `CanvasDrawContext` provides `ctx`, `width`, `height`, `frame`, `frameIndex`, `fps`, `fpsNum`, `fpsDen`, exact rational `time = (frame * fpsDen) / fpsNum` (fractional under `motionBlur`), `progress`, `seed`, and keyframe-resolved `params`.
- `Path2D` and `PathOp` (`Union`, `Intersect`, `Difference`, `Xor`, `ReverseDifference`) are re-exported from `cinecode/render`.
- Errors thrown inside `draw` are wrapped with `CC3105` naming the clip id.
