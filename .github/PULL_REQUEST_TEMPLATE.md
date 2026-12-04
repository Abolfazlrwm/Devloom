<!-- Thanks for contributing to DEVLOOM! Keep these invariants in view: -->

## What

<!-- One paragraph: what changes and why. Link issues with "Fixes #123". -->

## Checklist

- [ ] **Architecture boundary:** `src/core` stays free of `vscode` and Node built-ins (`pnpm test` enforces it)
- [ ] **Read-only contract:** nothing writes into the analyzed workspace, no shell execution
- [ ] **Zero runtime dependencies:** only devDependencies were touched
- [ ] **Findings carry ids, severities, and copyable fixes** where applicable
- [ ] `pnpm typecheck` passes
- [ ] `pnpm lint` passes
- [ ] `pnpm format:check` passes
- [ ] `pnpm test` passes (new behavior has new tests)
- [ ] `CHANGELOG.md` updated for user-visible changes
- [ ] `README.md` / `docs/` updated where behavior changed

## Verification

<!-- How you proved it: commands run, fixtures used, integration test output. -->
