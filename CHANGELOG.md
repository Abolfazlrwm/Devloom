# Changelog

All notable changes to DEVLOOM are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
adheres to [Semantic Versioning](https://semver.org/).

## [0.1.1] — Workspace Doctor, polished — 2026-11-29

A professional polish release: a dedicated DEVLOOM activity bar, rendered
Markdown reports, richer tooltips and fully automated releases.

### Added

- Dedicated DEVLOOM activity bar container with a heartbeat icon; the
  Workspace Doctor view moved out of the Explorer sidebar.
- Welcome view for first-time users with a one-click Run action and a
  privacy note (`viewsWelcome`), shown before the first analysis.
- `Devloom: Project Overview` now renders a live Markdown report in the
  built-in preview (virtual documents, no webviews) and auto-runs the first
  analysis when none exists yet.
- AI explanations render as Markdown in the preview panel with a
  privacy footer.
- Severity-aware completion notifications (error/warning/info styling) with
  **Show Findings** / **Project Overview** actions.
- View title actions: run, overview, report export; inline row actions for
  copy-fix and explain-with-AI; argument-only commands hidden from the
  palette.
- Automated release workflow: pushing a `v*` tag verifies on Ubuntu and
  Windows, packages the VSIX and publishes a GitHub Release with the
  artifact attached.
- Repository professionalism: `SECURITY.md`, `CONTRIBUTING.md`, `CODEOWNERS`,
  Dependabot, bug/feature issue templates, recommended VS Code extensions.
- Reproducible branded icon generator (`scripts/generate-icon.py`); refreshed
  extension icon.

### Changed

- Finding tooltips are rich Markdown: severity header with theme icon, check
  id, `file:line`, detail and the copyable fix as a fenced code block.
- Market-facing metadata: gallery banner, CI badge, homepage/issue links,
  richer keywords, command categories and icons.
- CI now enforces Prettier formatting in addition to lint/typecheck/test/build.
- Workspace trust declaration moved into `capabilities` (the schema VS Code
  actually reads) and virtual workspaces explicitly unsupported.

### Fixed

- The untrusted-workspace declaration was previously stored top-level and
  silently ignored by VS Code; it is now enforced via
  `capabilities.untrustedWorkspaces`.

## [0.1.0] — Workspace Doctor — 2026-11-27

Initial release.

### Added

- Read-only workspace analysis with native TreeView sidebar
  (`DEVLOOM — Workspace Doctor`) grouped by severity.
- Language detection: Python, JavaScript and TypeScript (analyzed); Go,
  Rust, Java, C#, Ruby and PHP (detected only).
- Package manager detection: pnpm, npm, yarn, pip, Poetry, uv and Pipenv,
  including lockfile and `packageManager` field evidence.
- Framework detection: Django, Flask, FastAPI, Express, NestJS, Next.js,
  React, Vue and Vite.
- Doctor engine with failure isolation, cancellation and progress
  reporting.
- Dependency and lockfile checks: invalid `package.json`, missing
  `node_modules`, missing lockfile, multiple conflicting lockfiles,
  `packageManager` mismatches, multiple Python dependency sources.
- Environment checks: `.env` gitignore coverage, `.env.example` presence
  and key-name sync (values never read), missing Python virtual
  environment, unresolved merge-conflict markers.
- Django checks: `DEBUG = True`, hardcoded or missing `SECRET_KEY`, empty
  `ALLOWED_HOSTS`, apps with models but no migrations.
- Findings with copyable fixes, jump-to-location, JSON and Markdown report
  export.
- Settings for scan limits and exclusions; honest `limited` declaration
  for untrusted workspaces.
- Optional BYOK AI assistant (OpenAI) with SecretStorage key management,
  explicit consent, metadata-only requests, disabled by default.
- Cross-platform CI on Ubuntu and Windows; MIT license; no telemetry.

[0.1.1]: https://github.com/Abolfazlrwm/Devloom/releases/tag/v0.1.1
[0.1.0]: https://github.com/Abolfazlrwm/Devloom/releases/tag/v0.1.0
