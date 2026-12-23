# Getting Started

Cinecode requires **Node.js `>=22.18.0`** (native ESM `"type": "module"` + native TypeScript type stripping). Older Node versions exit immediately with code `78` (`CC7001`).

## Key Invariants

- **Four Isolated Roots:** Every project keeps four non-overlapping directories under the project root:
  - `project.sourceDir` (`./src`) — authored TypeScript/JavaScript modules (read-only during render).
  - `project.mediaDir` (`./media`) — external images, video, audio, LUTs, fonts, 3D models (read-only).
  - `project.outputDir` (`./output`) — final rendered artifacts.
  - `project.cacheDir` (`.cinecode/cache`) — frame/chunk cache, checkpoints, and decode stores.
- **Erasable TypeScript Only:** Zero custom compiler needed; avoid runtime `enum` or `namespace` syntax and include explicit `.ts`/`.js` extensions on relative imports.
- **Offline & Zero Telemetry:** No telemetry exists. Network access occurs only on explicit user opt-in (`cinecode upgrade --confirm`, `cinecode media download --confirm`, or `--allow-network`).
- **Read-Only Preview (`cinecode preview` / `cinecode dev --preview`):** Serves a minimal read-only preview UI with zero disk writes inside the project tree (plain `cinecode dev` may use `.cinecode/cache`). Registered components (`characters`, `effects`, `audio`, `motions`, and `src/components/<category>/`) appear separately from render targets.

## Scaffold or Single-File Start

Scaffold a full project with presets (`starter`, `video`, `3d`, `graphic`, `audio`, `pdf`, `anime`):

```bash
npm create cinecode my-film -- --template 3d --ts
```

Or run zero-config in **file mode** from any `main.ts`:

```ts
import { compose, solid, text } from "cinecode";

export default compose({ name: "hello", size: "1080p", fps: 30, duration: "3s" }, [
  solid("#0f172a").for("3s"),
  text("Hello, Cinecode", { fontSize: 72, color: "#f8fafc", anchor: "center" }).for("3s"),
]);
```

## Deterministic Verify Loop

Always validate before rendering long videos:

1. `cinecode validate --json` — checks runtime, config schema, theme, manifest links, media paths, font coverage, and determinism (`Math.random()` is rejected with `CC3005`; use `random(seed)` from `cinecode/core`).
2. `cinecode inspect --json` & `cinecode render --explain --json` — inspect resolved tracks, duration, and parameter origins without running FFmpeg.
3. `cinecode still --file main.ts --frame 0 --out output/f0.png` — verify key frames directly.
4. `cinecode dev` / `cinecode preview` — inspect NLE timeline, 3D angles, audio LUFS, or cel onion-skinning live.
5. `cinecode test --update-snapshots` / `cinecode compare a.ts b.ts` — lock deterministic regression baselines.
6. `cinecode render --file main.ts --out output/hello.mp4` — encode final deliverable.
