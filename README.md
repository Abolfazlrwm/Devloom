<div align="center">

<img src="media/icon.png" width="128" alt="DEVLOOM logo" />

# DEVLOOM — Workspace Doctor

**Read-only diagnostics for your project — with copyable fixes.** · [فارسی](README.fa.md)

DEVLOOM scans your workspace, detects your stack, runs doctor checks for
dependencies, environment hygiene, Django, TypeScript, Docker Compose,
monorepo and repository health, and prescribes fixes you copy yourself. It
never edits workspace files, never runs a shell command, and phones nobody home.
Works in VS Code, in your terminal, and in CI — with SARIF output for
GitHub Code Scanning and a shareable single-file HTML dashboard.

[![CI](https://github.com/Abolfazlrwm/Devloom/actions/workflows/ci.yml/badge.svg)](https://github.com/Abolfazlrwm/Devloom/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Abolfazlrwm/Devloom?include_prereleases)](https://github.com/Abolfazlrwm/Devloom/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![VS Code engine](https://img.shields.io/badge/VS_Code-1.85%2B-007ACC.svg)](https://code.visualstudio.com/)
[![Runtime deps](https://img.shields.io/badge/runtime_deps-1-10b981.svg)](package.json)

[Install](#install) · [What it checks](#what-it-checks) · [Run in CI](#run-in-ci) · [Commands](#commands) · [Security model](#security-model) · [Development](#development)

</div>

---

## The doctor's office

DEVLOOM lives in its own activity bar panel — a heartbeat icon away from
your editor:

```
 DEVLOOM — Workspace Doctor
├─ Workspace Overview
│   ├─ Python              analyzed
│   ├─ pip                 requirements.txt
│   ├─ Django              framework detected
│   └─ dev · test           package.json scripts
├─ Findings (6)
│   ├─ Errors (3)
│   │   ├─ Hard-coded Django SECRET_KEY        mysite/settings.py:23
│   │   └─ .env is not ignored by git          .gitignore
│   ├─ Warnings (2)
│   │   └─ Django DEBUG mode is enabled        mysite/settings.py:12
│   └─ Info (1)
└─ Scan Details
    ├─ Files scanned     42
    └─ Workspace trust   trusted
```

Every finding row is actionable: click to jump to `file:line`, hover for a
rich tooltip with the fix as a fenced snippet, use the inline actions to
**copy the fix** or ask the optional **AI assistant** to explain it.
**Devloom: Project Overview** renders a live Markdown report in the preview
panel; results export to JSON, Markdown, SARIF or a single-file HTML
dashboard for your team.

Diagnostics in the Problems panel carry **quick fixes** too: the lightbulb
offers **Copy fix** (snippet to the clipboard) and — for findings that edit
a file — **Preview fix diff**, which opens VS Code's native diff editor with
your current file on the left and the suggested content in a read-only
virtual document on the right. The preview is strictly copy-only: DEVLOOM
has no write path, the suggestion is never applied, and you copy exactly
the lines you decide to keep.

After every run the status bar shows the **workspace health score** — a
single 0–100 number with a letter grade (`Devloom 87/100`), tinted yellow
below 80 and red below 60, so drift is impossible to miss. The scoring is
transparent: errors cost 12 points, warnings 5, info 1.5, hints 0.5.

The verdict is also a living thing: findings that point at a file appear in
the native **Problems panel** alongside your compiler and linter output, and
once you have run the doctor, DEVLOOM quietly **re-analyzes the workspace**
when the files that matter change (package manifests, lockfiles, tsconfig,
compose files, env markers, `.gitignore`, `.devloomrc.json`, ...) — window
progress, no toasts, no noise. Both behaviors have settings, and teams can
tune the doctor itself through a committed [`.devloomrc.json`](#configuration).

Multi-root workspaces get one honest verdict per folder: **Analyze
Workspace** runs the full doctor in every folder — each with its own
`.devloomrc.json`, detections and health score — and the panel adds a
Folders section with per-folder scores. Every finding knows its folder
(`folder/file:line` in locations), the Problems panel resolves diagnostics
under each root, and SARIF exports become one run per folder.

## What it checks

| Area               | Checks (severity when tripped)                                                                                                                                                                                                                                                                                                                                                          |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dependencies       | invalid `package.json` (error) · missing `node_modules` (error) · missing lockfile (error) · conflicting lockfiles (error) · `packageManager` field mismatch (error) · multiple Python dependency sources (warning) · unpinned requirements.txt entries (warning) · git refs, tarballs and dist-tag dependencies (info) · package.json entry points pointing at missing files (warning) |
| Environment        | `.env` not gitignored (error) · `.env.example` missing or out of sync (hint) · merge-conflict markers left in files (error) · missing Python virtualenv (hint)                                                                                                                                                                                                                          |
| Django             | `DEBUG = True` (warning) · hard-coded or missing `SECRET_KEY` (error) · empty `ALLOWED_HOSTS` (warning) · apps with models but no migrations (warning)                                                                                                                                                                                                                                  |
| TypeScript config  | missing `tsconfig.json` (warning) · `strict` not enabled, resolved through `extends` chains (warning) · broken `extends` target (error) · `include` entry matching nothing (warning) · legacy `target` (hint)                                                                                                                                                                           |
| Docker Compose     | obsolete top-level `version` key (warning) · unpinned or `:latest` images (warning) · databases published on `0.0.0.0` (warning) · hardcoded credentials in `environment` (error) · missing `env_file` (error)                                                                                                                                                                          |
| Containers         | Dockerfile without a `.dockerignore` — stack-aware starter preview, `COPY . .` called out explicitly (warning) · unpinned or `:latest` base images (warning) · `ENV` secrets baked into the image (warning) · remote `ADD` downloads (info)                                                                                                                                             |
| Monorepo hygiene   | dead workspace glob (warning) · workspace path without `package.json` (error) · duplicate package names (error) · packages missing `name`/`version` (hint) · mixed lockfiles (warning) · publishable root (warning)                                                                                                                                                                     |
| VCS & secrets      | missing `.gitignore` with a stack-aware starter (warning) · `.env` variants/nested env files a `git add .` would commit (error) · `node_modules`/`venv` on disk but not ignored (warning) · OS junk files tracked (hint) · lockfiles matched by `.gitignore` (warning) · tracked private keys and credential files (error) · `.npmrc` auth tokens (error)                               |
| Repository hygiene | no README (warning) · no license file (hint) · no `.editorconfig` with a stack-aware starter (hint) · `package.json` without a `test` script (info) · nearly-empty README (info)                                                                                                                                                                                                        |
| CI                 | no CI configuration among GitHub Actions/GitLab/CircleCI/Azure/Bitbucket/Travis/Drone/Woodpecker/Jenkins — copyable, package-manager-aware Actions starter (info) · literal secrets in workflow env (warning) · dependency installs without a cache (hint)                                                                                                                              |

**Detected stacks:** Python, JavaScript, TypeScript (analyzed); Go, Rust,
Java, C#, Ruby, PHP (reported only). Package managers: pnpm, npm, yarn, pip,
Poetry, uv, Pipenv. Frameworks: Django, Flask, FastAPI, Express, NestJS,
Next.js, React, Vue, Vite.

## Install

**Want the editor extension?** [Download the latest VSIX](https://github.com/Abolfazlrwm/Devloom/releases/latest)
and choose **Extensions → … → Install from VSIX** in VS Code.
For automated reports, use the [CI guide](docs/ci.md) instead.
[Baseline tests](test/baseline.test.ts) show why moving a finding to another line does not make it new.

**One line (macOS, Linux, WSL, Git Bash)** — grabs the latest release and
installs it into whatever editor CLI it finds (`code`, `codium`, ...):

```bash
curl -fsSL https://raw.githubusercontent.com/Abolfazlrwm/Devloom/main/scripts/install.sh | sh
```

**From the GitHub release (works everywhere, no account needed)**

1. Grab the latest `devloom-<version>.vsix` from
   [Releases](https://github.com/Abolfazlrwm/Devloom/releases).
2. VS Code → Extensions view (`Ctrl+Shift+X`) → `···` → **Install from
   VSIX...** → pick the file.

**From Open VSX** (VSCodium, Gitpod, Windsurf, Theia — goes live with the
maintainer's first [publish](docs/publishing.md), which needs only a free
email-based account):

```bash
codium --install-extension Abolfazlrwm.devloom
```

**From source**

```bash
git clone https://github.com/Abolfazlrwm/Devloom.git
cd Devloom
pnpm install --frozen-lockfile
pnpm vsix
code --install-extension devloom-*.vsix
```

Requires VS Code 1.85+.

## Run in CI

The extension ships a dependency-free headless CLI built from the same
core — the identical doctor, no editor required:

```bash
node dist/cli.js analyze . --format markdown                 # human report
node dist/cli.js analyze . --format sarif -o devloom.sarif   # for Code Scanning
node dist/cli.js analyze . --fail-on warning                 # exit 1 on warnings+
node dist/cli.js analyze . --baseline devloom-baseline.json  # fail on new findings only
```

Adopting the doctor on an existing codebase? Commit a JSON report as a
baseline and CI fails only on findings that are not in it — see
[baselines in docs/ci.md](docs/ci.md#adopting-devloom-on-an-existing-codebase-baselines).
Use a different output file for the new report. With `--format json`,
[`summary.baseline.newIndexes`](docs/ci.md#read-a-comparison-in-json) points to the
new rows in the full list without hiding previously known findings.

Upload the SARIF file with `github/codeql-action/upload-sarif@v3` and every
finding becomes a code-scanning alert, rule = finding id. This repository
runs the scan on itself — see the DEVLOOM tool under **Security → Code
scanning**. Full recipes for GitHub Actions and any other CI live in
[docs/ci.md](docs/ci.md).

## Commands

| Command                             | Description                                                                              |
| ----------------------------------- | ---------------------------------------------------------------------------------------- |
| `Devloom: Project Overview`         | Render the last analysis as a Markdown preview (runs the doctor first if needed).        |
| `Devloom: Analyze Workspace`        | Full read-only analysis with progress and cancellation.                                  |
| `Devloom: Open Finding`             | Jump to a finding at its `file:line`.                                                    |
| `Devloom: Copy Fix`                 | Copy the selected finding's fix to the clipboard.                                        |
| `Devloom: Preview Fix Diff`         | Open the native diff editor for a finding's fix (copy-only, never applied).              |
| `Devloom: Export Report (JSON)`     | Save the report as JSON.                                                                 |
| `Devloom: Export Report (Markdown)` | Save the report as Markdown.                                                             |
| `Devloom: Export Report (SARIF)`    | Save the report as SARIF 2.1.0 for Code Scanning and other CI consumers.                 |
| `Devloom: Export Report (HTML)`     | Save the report as one self-contained HTML dashboard — no JS, no assets, opens anywhere. |
| `Devloom: Configure AI Assistant`   | Store or remove your OpenAI API key (BYOK).                                              |
| `Devloom: Explain Finding with AI`  | Ask the optional assistant to explain a finding.                                         |

## Settings

| Setting                         | Default                             | Description                                                              |
| ------------------------------- | ----------------------------------- | ------------------------------------------------------------------------ |
| `devloom.analysis.maxFiles`     | `5000`                              | Maximum number of files collected during a scan.                         |
| `devloom.analysis.excluded`     | `node_modules`, `.git`, `venv`, ... | Directory names skipped during the scan.                                 |
| `devloom.analysis.maxReadChars` | `200000`                            | Files longer than this many characters are skipped while reading.        |
| `devloom.ai.enabled`            | `false`                             | Enable the optional BYOK AI assistant.                                   |
| `devloom.ai.model`              | `gpt-4o-mini`                       | OpenAI chat model used by the assistant.                                 |
| `devloom.statusBar.enabled`     | `true`                              | Show the health score in the status bar after each analysis.             |
| `devloom.problems.enabled`      | `true`                              | Surface findings as diagnostics in the native Problems panel.            |
| `devloom.analyze.autoRefresh`   | `true`                              | After the first analysis, silently re-analyze when watched files change. |

## Configuration

VS Code settings are per-user. For decisions that belong to the **repo** —
tuning severities, silencing families, excluding paths — commit a
`.devloomrc.json` next to your manifest:

```jsonc
{
  "$schema": "./schemas/devloomrc.schema.json",
  // Exact ids always win over wildcards.
  "rules": {
    "repo.license-missing": "off", // silence this one check
    "tsconfig.*": "warning", // whole family at once
    "env.gitignore-env": "error", // error | warning | info | hint | off
  },
  // gitignore semantics; findings under these paths disappear
  // from the report AND from the health score.
  "ignore": ["vendor/", "generated/**"],
}
```

- Comments and trailing commas are fine (parsed as JSONC).
- The file is validated in the editor through a bundled JSON schema and
  re-validated by the doctor itself: a broken file, an unknown rule id or a
  typo'd key becomes a finding — misconfiguration is never silent.
- `rules` accepts exact check ids (`env.gitignore-env`), family wildcards
  (`tsconfig.*`) or bare family names (`tsconfig`). Export the JSON report
  to see the exact ids your workspace produces.
- `ignore` follows gitignore semantics (`vendor/`, `generated/**`, `!keep`).
- Reports tell the truth: both exports and the Project Overview state how
  many findings were suppressed or re-severitied, so a silenced doctor
  stays visible as a choice.

## Security model

- **Read-only.** DEVLOOM never modifies workspace files and never executes
  shell commands. Fixes are copyable text you apply yourself.
- **Secrets stay local.** `.env` files are parsed for variable _names_ only;
  values never enter findings, tooltips, reports or logs.
- **Workspace trust.** Declared `limited`: in untrusted workspaces the
  analysis stays read-only and skips checks that inspect environment file
  contents. Virtual workspaces are not supported.
- **AI is opt-in BYOK.** Disabled by default. The key lives in VS Code
  SecretStorage, an explicit consent precedes the first request, and only
  finding metadata and stack names are ever sent — never file contents or
  environment values.
- **No telemetry.** No analytics, no crash reporting, no usage data.

Full policy: [SECURITY.md](SECURITY.md).

## Development

Requires Node.js 24.5+ and pnpm 9 (`@vscode/test-electron`'s minimum Node version).

```bash
pnpm install --frozen-lockfile
pnpm lint         # eslint, incl. architecture guard (no vscode in src/core)
pnpm format:check # prettier
pnpm typecheck    # tsc --noEmit, strict mode
pnpm test         # vitest core suite (fixtures + architecture tests)
pnpm test:coverage # same suite with v8 coverage and enforced thresholds
pnpm build        # esbuild bundle to dist/extension.js
pnpm vsix         # package a release-ready .vsix
pnpm test:vsix    # run the packaged VSIX inside a real VS Code (see below)
```

Debug with the **Run Extension** launch configuration (F5). CI recipes live in [docs/ci.md](docs/ci.md). The core suite
runs against an in-memory filesystem, so it behaves identically on Linux and
Windows CI.

### Integration testing against the packaged VSIX

`pnpm test:vsix -- <projectDir> [projectDir2 ...] [--out <outputDir>]` (env:
`DEVLOOM_VSIX_DIR`, `DEVLOOM_VSIX_FILE`, `DEVLOOM_VSCODE_PATH`) launches a
real VS Code with the packaged extension bits, installs the `.vsix` through
the editor's own CLI, opens the workspace (two or more directories open a
multi-root workspace), runs `Devloom: Analyze Workspace` and asserts on the
published result. It runs on Linux, macOS and Windows (on Windows the
runner launches the editor CLI without a shell, so paths with spaces work).
v0.2.0 was validated this way against real open-source
projects: a rendered cookiecutter-django app, MDN's locallibrary tutorial,
VueUse and Express — which is also how the django-environ `SECRET_KEY`
false positive was found and fixed.

### Architecture

```
src/
  extension.ts        thin VS Code entry point
  core/               framework-free analysis engine (no vscode imports)
    types.ts          FileReader, Check, Finding, ProjectContext
    fs/               walker + guarded reads (FileReader only)
    analyzer/         language, package manager, framework detection
    doctor/           check engine + checks/ (deps, env, django, compose,
                      tsconfig, monorepo, vcs, repo) + gitignore matcher
                      and health scoring
    report/           overview, JSON, Markdown, SARIF and HTML report builders
    ai/               optional BYOK provider layer
  vscode/             VS Code glue: commands, tree, documents, status bar
  cli/                headless CLI entry (bin.ts -> dist/cli.js)
media/                icon + activity bar artwork (reproducible via scripts/)
walkthroughs/         welcome walkthrough step markdown
test/
  fixtures/           node-basic, django-basic and plain sample projects
  *.test.ts           core suites + architecture and manifest guards
```

The core/VS Code boundary is enforced twice: by an ESLint restricted-imports
rule and by architecture tests that fail CI if `src/core` ever grows a
`vscode` or Node built-in import.

### Releasing

Tags drive releases. Pushing `v*` runs the full verification matrix, packages
the VSIX and publishes a GitHub Release with the artifact attached
(`.github/workflows/release.yml`). Conventional Commits only; history on
`main` is never rewritten.

### Registries

GitHub Releases are the primary channel — every `v*` tag publishes a
downloadable VSIX automatically, no credentials involved. Open VSX (used
by VSCodium, Gitpod, Windsurf and Theia) is one free, cardless token away:
create an access token at [open-vsx.org](https://open-vsx.org), store it as
the `OVSX_PAT` secret, and the publish workflow uploads every future
release. The Visual Studio Marketplace is intentionally out of the
pipeline — its sign-up requires regional payment verification that DEVLOOM
refuses to gate on. The full story lives in
[docs/publishing.md](docs/publishing.md).

## Roadmap

- 0.6 ✅ — quick-fix diff previews (shipped: copy-only, never auto-applied)
- 0.7 ✅ — multi-root workspaces: one verdict for every folder (shipped)
- 0.8 ✅ — the report you can share: one self-contained HTML dashboard (shipped)
- 0.9 ✅ — three new doctor rounds: CI config, .dockerignore, .editorconfig (shipped)
- 0.10 ✅ — the doctor's full sweep: twelve new checks across secrets, supply chain, Node integrity, containers and CI (shipped)
- later — localized UI, remote/workspace containers (out of scope for 0.x)

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## License

MIT © Abolfazlrwm
