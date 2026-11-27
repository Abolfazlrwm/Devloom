# Changelog

All notable changes to DEVLOOM are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
adheres to [Semantic Versioning](https://semver.org/).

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

[0.1.0]: https://github.com/Abolfazlrwm/Devloom/releases/tag/v0.1.0
