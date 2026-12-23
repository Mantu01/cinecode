# cinecode Test Suite

All tests for the `cinecode` package live here and import production code from `../dist/esm`.

## Layout

| Path | Purpose |
| --- | --- |
| `unit/<module>/` | Focused tests for one module (`core`, `cli`, `dev`, `renderer`, `pipeline`, `tts`, ...). |
| `integration/render/` | End-to-end render, still, export, and output-format tests. |
| `integration/hmr/` | Read-only preview, HMR, studio, and WebSocket/HTTP tests. |
| `helpers/` | Shared temp-dir, seeded RNG, ffmpeg, and clip-fuzz helpers plus worker fixtures. |

## Conventions

- Test files use feature or behaviour names (`audio-bus-routing.test.ts`), never phase numbers.
- Test-to-test imports use explicit `.ts` extensions because Node runs the files with native type stripping.
- Helpers resolve through `helpers/index.ts`.
- Every test is offline, deterministic, seeds randomness, and removes temporary directories (`os.tmpdir()`).

## Commands

```bash
npm test                       # this package, all suites
node scripts/run-tests.mjs unit
node scripts/run-tests.mjs integration
node scripts/run-tests.mjs renderer   # path substring filter
```
