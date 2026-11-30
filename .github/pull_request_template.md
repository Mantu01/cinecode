## Summary

Describe what this pull request changes and why.

## Related Issues / Phase

- Closes #

## Verification

Confirm every check you ran locally against your final edits:

- [ ] `pnpm lint` passes
- [ ] `pnpm typecheck` passes
- [ ] `pnpm build` passes
- [ ] `pnpm verify` passes (26 contract checks, `check:boundaries`, `check:docs`, and hygiene gates)
- [ ] `pnpm check:acceptance` passes (if CLI surface, packaging, or templates changed)
- [ ] `pnpm verify:artifact:full` passes (if package exports or scaffold templates changed)
- [ ] Generated docs regenerated via `pnpm generate:docs` and verified via `pnpm check:docs` (if CLI commands, config, errors, or machine contracts changed)

## Invariants Checklist

- [ ] No new file in `packages/*/src/` exceeds 400 lines
- [ ] New failure modes carry a `CCxxxx` error code, message, and fix hint
- [ ] `--json` commands write a single JSON envelope to `stdout` and keep diagnostics on `stderr`
- [ ] Changes maintain LF line endings per `.gitattributes` and `.editorconfig`
- [ ] `CHANGELOG.md` updated if changes are user-facing
