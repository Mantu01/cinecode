# Cinecode Project Agent Guide

## Layout & Roots

- `main.ts` / `main.js`: single-file entry exporting `compose(...)`.
- `media/`: read-only media assets; reference via `cinecode:media` (`media("clip.mp4")`).
- `output/`: rendered videos and stills.
- `.cinecode/cache/`: render and probe caches.

## Level 1–3 Authoring Cheat Sheet

- **Level 1 (`compose`, `sequence`, `crossfade`)**: `export default compose({ name, size: "1080p", fps: 30 }, [sequence([...])])`
- **Level 2 (tracks & keyframes)**: `track("main", [shape(...), text(...)])`, `keyframes: { "transform.x": [[0, 0], [1, 300]] }`
- **Level 3 (editing & adjustments)**: `trim`, `split`, `splice`, `adjustmentLayer`

## Commands & Verification Loop

1. `cinecode validate --json` — inspect `error.code`, `location`, and `fixHint`.
2. `cinecode explain <CCxxxx>` — print reason, fix hint, and docs link.
3. `cinecode still --file main.ts --frame 0` — render a deterministic PNG still.
4. `cinecode compare a.ts b.ts --json` — pixel-diff two compositions.

## Rules

- Use erasable TypeScript only (no `enum`, no `namespace`, explicit file extensions on relative imports).
- Never write outside `output/` or `.cinecode/cache/`.
- Never fabricate placeholder assets; use `cinecode:media` or procedural shapes/solids.
