# Security policy

## Supported versions

| Version | Supported          |
| ------- | ------------------ |
| 0.10.x  | :white_check_mark: |
| <0.10.0 | :x:                |

## Reporting a vulnerability

Please use **GitHub Security Advisories** ("Report a vulnerability" in the
Security tab of this repository). Do not open public issues for suspected
vulnerabilities. You will get a response within 72 hours.

## How DEVLOOM treats your workspace

DEVLOOM is designed so that running it can never damage or leak data from a
project:

- **Read-only.** DEVLOOM never writes, deletes or formats workspace files,
  and never executes shell commands. `child_process` and direct `fs` usage
  are banned from `src/core` by ESLint and by architecture tests.
- **Sandboxed I/O.** All core logic sees the workspace through a minimal
  `FileReader` interface (`exists` / `read` / `list`) with size and file-count
  limits; `node_modules`, `.git`, `venv`, `dist`, `build` and friends are
  never traversed. The only writes DEVLOOM ever performs are report files you
  export through the native save dialog.
- **Secrets stay local.** `.env` files are parsed for variable _names_ only.
  Values are never read into findings, tooltips, reports or logs.
- **No telemetry.** No analytics, no crash reporting, no usage data.
- **AI is opt-in BYOK.** The assistant is disabled by default, stores your
  API key in VS Code SecretStorage, asks for explicit consent before the
  first request, and only ever sends finding metadata and detected stack
  names — never file contents or environment values. It refuses to run in
  untrusted workspaces.
- **Workspace trust.** Declared `limited` in `capabilities`: in untrusted
  workspaces DEVLOOM keeps the analysis read-only and skips checks that
  inspect environment file contents.
