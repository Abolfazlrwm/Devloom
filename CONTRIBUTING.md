# Contributing to DEVLOOM

Thanks for your interest in making the Workspace Doctor better.

## Development setup

Requirements: **Node.js 24.5+**, **pnpm 9** (`@vscode/test-electron` requires Node.js 24.5+).

```bash
git clone https://github.com/Abolfazlrwm/Devloom.git
cd Devloom
pnpm install --frozen-lockfile
```

## Quality gates

Every change must keep all gates green — CI enforces them on Ubuntu and
Windows alike:

```bash
pnpm lint         # ESLint, including the architecture guard
pnpm format:check # Prettier
pnpm typecheck    # TypeScript, strict mode
pnpm test         # Vitest core suite (448 tests in the latest run)
pnpm test:coverage # the same suite with coverage thresholds (CI runs this)
pnpm build        # esbuild bundle to dist/extension.js
```

Before committing, run `pnpm format` so formatting stays canonical.

## Architecture rules

- `src/core` is **framework-free**: no `vscode` imports, no Node built-ins,
  no shell execution. It accesses the workspace only through the `FileReader`
  abstraction and is unit-tested against an in-memory filesystem.
- `src/vscode` contains all VS Code glue (commands, tree view, services).
- Security rules (read-only analysis, `.env` names only, no telemetry) apply
  to every change. See [SECURITY.md](SECURITY.md).
- Workspace content is untrusted input. Any path, name or value from the
  analyzed workspace that ends up in a copyable fix _command_ must go through
  `shellQuote` (`src/core/shell.ts`), and option parsing must be ended with
  `--` where the tool supports it. References read from files (`extends`,
  `env_file`, ...) are resolved with `resolveWorkspacePath`
  (`src/core/fs/paths.ts`), which refuses to leave the workspace root.
- Command ids/titles live in `src/core/commands.ts` and are kept in sync with
  `package.json` by `test/commands.test.ts`.

## Commit convention

[Conventional Commits](https://www.conventionalcommits.org/) are required:
`feat`, `fix`, `chore`, `test`, `docs`, `ci`, `refactor`, `build`. History is
never rewritten on `main`.

## Pull requests

1. Create a feature branch from `main`.
2. Add or update tests for any behavior change.
3. Ensure all quality gates pass locally.
4. Open a PR with a clear description; CI must be green on both runners.
