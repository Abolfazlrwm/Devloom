# DEVLOOM — Workspace Doctor

[![CI](https://github.com/Abolfazlrwm/Devloom/actions/workflows/ci.yml/badge.svg)](https://github.com/Abolfazlrwm/Devloom/actions/workflows/ci.yml)

DEVLOOM is a VS Code extension that reads your workspace, detects environment
problems, and suggests fixes.

> Status: early development. Version 0.1.0 has not been released yet.

## Development

Requires Node.js 18+ and pnpm 9.

```bash
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Run and debug the extension in VS Code with the `Run Extension` launch
configuration (F5).

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `devloom.analysis.maxFiles` | `5000` | Maximum number of files collected during a workspace scan. |
| `devloom.analysis.excluded` | `node_modules`, `.git`, `venv`, ... | Directory names skipped during the scan. |
| `devloom.analysis.maxReadChars` | `200000` | Files longer than this many characters are skipped while reading. |

## Security model

- **Read-only**: DEVLOOM never modifies workspace files and never executes
  shell commands; suggested fixes are copyable text only.
- **Secrets stay local**: `.env` files are parsed for variable *names* only;
  values are never read into findings, reports or logs.
- **Workspace trust**: DEVLOOM declares `limited` support for untrusted
  workspaces — analysis stays read-only and skips checks that inspect
  environment file contents.

## License

MIT © Abolfazlrwm
