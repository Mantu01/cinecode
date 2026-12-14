# cinecode Test Suite

All tests for the `cinecode` package live here and import production code from `../dist/esm`.

## Layout

| Path | Purpose |
| --- | --- |
| `unit/<module>/` | Focused tests for one module (`core`, `cli`, `dev`, `renderer`, `pipeline`, `tts`, ...). |
| `integration/render/` | End-to-end render, still, export, and output-format tests. |
| `integration/hmr/` | Read-only preview, HMR, studio, and WebSocket/HTTP tests. |
| `golden/` | PNG baselines, the pixel-diff corpus, and the golden `CHANGELOG.md`. |
| `helpers/` | Shared temp-dir, seeded RNG, ffmpeg, golden, and clip-fuzz helpers plus worker fixtures. |
| `types/` | Ambient declarations needed by tests. |
| `fixtures/` | Shared static inputs, only when several tests need the same bytes. |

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
node scripts/run-tests.mjs golden
node scripts/run-tests.mjs renderer   # path substring filter
```

Update golden frames only with a documented reason:

```bash
UPDATE_GOLDENS=1 GOLDEN_NOTE="why the frame changed" node scripts/run-tests.mjs golden
```
