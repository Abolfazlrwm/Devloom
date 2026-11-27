# DEVLOOM — Workspace Doctor

[![CI](https://github.com/Abolfazlrwm/Devloom/actions/workflows/ci.yml/badge.svg)](https://github.com/Abolfazlrwm/Devloom/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

DEVLOOM reads your workspace, detects environment problems, and prescribes
fixes — a read-only doctor for your project setup.

![DEVLOOM icon](media/icon.png)

## What it does

Run **Devloom: Analyze Workspace** and DEVLOOM scans the open folder to answer:

- **What is this project?** Languages (Python, JavaScript, TypeScript — plus
  detected-only ecosystems like Go, Rust, Java, C#, Ruby, PHP), package
  managers (pnpm, npm, yarn, pip, Poetry, uv, Pipenv) and frameworks
  (Django, Flask, FastAPI, Express, NestJS, Next.js, React, Vue, Vite).
- **Is the environment healthy?** The doctor engine runs checks for missing
  `node_modules`, missing or conflicting lockfiles, `packageManager`
  mismatches, `.env` hygiene (gitignore coverage, `.env.example` presence
  and sync), missing Python virtual environments, unresolved merge-conflict
  markers, and Django settings risks (`DEBUG = True`, hardcoded
  `SECRET_KEY`, empty `ALLOWED_HOSTS`, missing migrations).
- **How do I fix it?** Every finding ships with an explanation and a
  copyable fix — a shell command or a config snippet you apply yourself.

Results appear in the **DEVLOOM — Workspace Doctor** tree view in the
Explorer sidebar, grouped by severity. Findings link to the exact
`file:line`, and fixes are one click away on the clipboard. You can export
the full report as JSON or Markdown.

## Install

### From the GitHub release (VSIX)

1. Download `devloom-0.1.0.vsix` from the
   [0.1.0 release](https://github.com/Abolfazlrwm/Devloom/releases/tag/v0.1.0).
2. In VS Code: Extensions view (`Ctrl+Shift+X` / `Cmd+Shift+X`) → `···` menu →
   **Install from VSIX...** → pick the downloaded file.

### From source

```bash
git clone https://github.com/Abolfazlrwm/Devloom.git
cd Devloom
pnpm install --frozen-lockfile
pnpm vsix
code --install-extension devloom-0.1.0.vsix
```

Requirements: VS Code 1.85 or newer.

## Commands

| Command                             | Description                                                                     |
| ----------------------------------- | ------------------------------------------------------------------------------- |
| `Devloom: Project Overview`         | Summarize the last analysis: languages, package managers, frameworks, findings. |
| `Devloom: Analyze Workspace`        | Run the full read-only analysis with progress and cancellation.                 |
| `Devloom: Open Finding`             | Open a finding at its `file:line` location.                                     |
| `Devloom: Copy Fix`                 | Copy the selected finding's fix text to the clipboard.                          |
| `Devloom: Export Report (JSON)`     | Save the report as JSON.                                                        |
| `Devloom: Export Report (Markdown)` | Save the report as Markdown.                                                    |
| `Devloom: Configure AI Assistant`   | Store or remove your OpenAI API key (BYOK).                                     |
| `Devloom: Explain Finding with AI`  | Ask the optional AI assistant to explain a finding.                             |

## Settings

| Setting                         | Default                             | Description                                                       |
| ------------------------------- | ----------------------------------- | ----------------------------------------------------------------- |
| `devloom.analysis.maxFiles`     | `5000`                              | Maximum number of files collected during a workspace scan.        |
| `devloom.analysis.excluded`     | `node_modules`, `.git`, `venv`, ... | Directory names skipped during the scan.                          |
| `devloom.analysis.maxReadChars` | `200000`                            | Files longer than this many characters are skipped while reading. |
| `devloom.ai.enabled`            | `false`                             | Enable the optional BYOK AI assistant.                            |
| `devloom.ai.model`              | `gpt-4o-mini`                       | OpenAI chat model used by the AI assistant.                       |

## Security model

- **Read-only.** DEVLOOM never modifies workspace files and never executes
  shell commands. Fixes are copyable text you apply yourself.
- **Secrets stay local.** `.env` files are parsed for variable _names_ only;
  values are never read into findings, reports or logs.
- **Workspace trust.** DEVLOOM declares `limited` support for untrusted
  workspaces: the analysis stays read-only and skips checks that inspect
  environment file contents.
- **AI is opt-in BYOK.** The assistant is disabled by default. The API key
  lives in VS Code SecretStorage, and an explicit consent prompt precedes
  the first request. Only finding metadata and stack names are sent — never
  file contents or environment values — and the assistant refuses to run in
  untrusted workspaces.
- **No telemetry.** DEVLOOM 0.1.0 does not collect or transmit any usage
  data.

## Supported stacks in 0.1.0

| Area             | Analyzed                                                                                | Detected only                 |
| ---------------- | --------------------------------------------------------------------------------------- | ----------------------------- |
| Languages        | Python, JavaScript, TypeScript                                                          | Go, Rust, Java, C#, Ruby, PHP |
| Package managers | pnpm, npm, yarn, pip, Poetry, uv, Pipenv                                                | —                             |
| Frameworks       | Django, Flask, FastAPI, Express, NestJS, Next.js, React, Vue, Vite                      | —                             |
| Checks           | Dependencies & lockfiles, `.env` hygiene, virtualenvs, merge conflicts, Django settings | —                             |

Out of scope for 0.1.0: modifying files, auto-applying fixes, remote or
container workspaces, monorepo-specific handling, non-English UI, and
telemetry of any kind.

## Development

Requires Node.js 18+ and pnpm 9.

```bash
pnpm install --frozen-lockfile
pnpm lint        # eslint (incl. architecture guard: no vscode imports in src/core)
pnpm typecheck   # tsc --noEmit (strict mode)
pnpm test        # vitest (core suite, fixtures, architecture tests)
pnpm build       # esbuild bundle to dist/extension.js
pnpm vsix        # package a marketplace-ready .vsix
```

Run and debug the extension in VS Code with the `Run Extension` launch
configuration (F5). The test suite covers the framework-free core through
an in-memory filesystem, so it runs identically on Linux and Windows CI.

### Architecture

```
src/
  extension.ts        thin VS Code entry point
  core/               framework-free analysis engine (no vscode imports)
    types.ts          FileReader, Check, Finding, ProjectContext
    fs/               walker + guarded reads (FileReader only)
    analyzer/         language, package manager, framework detection
    doctor/           check engine + dependency, environment, django checks
    report/           JSON and Markdown report builders
    ai/               optional BYOK provider layer
  vscode/             VS Code glue: commands, tree view, services
test/
  fixtures/           node-basic, django-basic and plain sample projects
  *.test.ts           core suites + architecture and manifest guards
```

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## License

MIT © Abolfazlrwm
