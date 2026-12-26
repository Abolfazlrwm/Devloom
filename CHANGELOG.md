# Changelog

All notable changes to DEVLOOM are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- With `--baseline` and JSON output, `summary.baseline` records new, known
  and resolved counts plus zero-based indexes of the new findings. The full
  list remains available and can be reused as a baseline.

### Fixed

- The CLI now rejects a baseline and output that refer to the same file,
  including hard links, and no longer consumes a short flag as the output path.
- Baselines saved with a UTF-8 byte order mark are accepted.

### Changed

- Development and CI use Node.js 24, because `@vscode/test-electron` 4 needs
  24.5 or newer. The extension and the CLI are still built for Node.js 18, and
  CI runs the CLI on it.
- CI runs the packaged VSIX in a real VS Code on Linux and Windows.

## [0.11.0] — The Doctor's Hardening — 2026-12-07

An engineering-audit release: two vulnerability fixes plus hardening,
false-positive fixes in three checks, CLI exit-code fixes, a 26–67× faster workspace scan, and
CI baselines so the doctor can gate an existing codebase from day one.
Every fix ships with a regression test. Reports are unchanged except
where a finding was wrong.

### Added

- **CLI `--baseline <report.json>`** (alias `-b`): only findings missing
  from an earlier DEVLOOM JSON report count toward `--fail-on`. Findings
  are matched by check id, folder, file and title (line numbers are
  ignored), one-for-one. Reports still list every finding; stderr adds
  `N new, M known, K resolved` and names each new finding. An unreadable
  or malformed baseline is a usage error (exit `2`), never a silent pass.
  See [docs/ci.md](docs/ci.md#adopting-devloom-on-an-existing-codebase-baselines).
- `pnpm test:coverage` with enforced thresholds; CI uploads the report.

### Security

- **Command injection through copyable fix commands.** Workspace paths,
  directory names and package names were interpolated into suggested
  commands inside double quotes (`git rm --cached "<file>"`) or unquoted
  (`git check-ignore -v <file>`, `makemigrations <app>`). In a cloned
  repository containing a directory named e.g. `$(curl … | sh)`, pasting
  the suggested fix executed code. Values are now POSIX single-quoted and
  `git`/`head` end option parsing with `--`.
- **The scanner no longer follows directory symlinks or junctions.** A
  link loop made the walk spin until the file limit, and a link to a
  directory outside the workspace pulled foreign files into the analysis.
  Symlinked files (e.g. a linked `.env`) are still analyzed.
- AI requests are bounded by a 30 s timeout (a stalled connection no
  longer spins forever) and HTTP errors are explained without echoing the
  response body.
- The HTML report declares a restrictive Content-Security-Policy
  (no scripts, no external fetches).
- Development tooling: all 21 `pnpm audit` advisories (4 critical,
  3 high) resolved — vitest 4, scoped overrides for `cross-spawn` and
  `minimatch`. The shipped extension's production dependencies were not
  affected. CI and the release workflow now fail on high/critical
  advisories.

### Fixed

- `tsconfig.extends-missing` (error), `tsconfig.include-missing` and
  `compose.env-file-missing` (error) reported references that point
  outside the workspace as missing — e.g. a monorepo package opened on
  its own whose tsconfig extends `../../tsconfig.base.json`, or
  `env_file: /etc/app.env`. Such references are now treated as
  unverifiable and stay silent; backslash separators are accepted.
- `compose.port-public` never matched RabbitMQ images (typo in the
  pattern).
- CLI: a crash (e.g. an unwritable `--output`) exited with `1` — the code
  for "findings found" — instead of the documented `2`; passing a file
  instead of a folder analyzed nothing and exited `0`. Both now exit `2`
  with a clear message.
- Auto-refresh dropped a file change that happened while an analysis was
  running, leaving a stale verdict; the change is now retried once the
  running analysis finishes.
- `pnpm test:vsix` works on Windows (the editor CLI is launched without a
  shell; drive-letter case is ignored in path comparisons).

### Performance

- The workspace walk lists each directory once with entry types instead
  of probing every file with a failing `readdir`. Measured with the CLI
  on a synthetic tree: 5,000 files 16.8 s → 0.64 s, 20,000 files
  83.7 s → 1.24 s. Reports are identical before and after.

### Changed

- `@types/vscode` is pinned to the minimum supported editor (`~1.85.0`)
  so code cannot compile against newer editor APIs; Dependabot ignores
  typings and toolchain majors that would break that contract or the
  Node 20.19 CI baseline, and groups routine dev-tooling bumps.
- GitHub Releases use the matching CHANGELOG section as release notes;
  the release stops if the tag does not match `package.json`.

### Docs

- Align the supported security-fix line with package version 0.10.0 and
  clarify that the doctor never edits workspace files (while exported reports
  remain user-initiated writes).
- Correct the runtime dependency badge/metadata (`yaml` is the sole runtime dependency) and refresh the contributor test count from the latest CI run.
- Raise the documented and CI Node.js baseline to 20.19, matching ESLint 10's declared engine requirement.
- `docs/ci.md` documents baselines and lists the `html` format that the
  CLI already supported; CONTRIBUTING records the untrusted-input rules.

## [0.10.0] — The Doctor's Full Sweep — 2026-12-04

Twelve new checks join the doctor across six rounds — secrets, supply chain,
Node package integrity, containers, CI and README hygiene. The check count
grows from 39 to 51, and every new finding ships a copy-only fix, exactly
like the rest of DEVLOOM. Nothing is ever written to the workspace.

### Added

- **`security.credential-file-tracked` (error)**: private key material in the
  workspace — `id_rsa`/`id_dsa`/`id_ecdsa`/`id_ed25519`, `.p12`/`.pfx`/
  `.keystore`/`.jks`, `.htpasswd`, `.git-credentials` — is flagged by name
  alone. Ambiguous `.pem`/`.key` files are content-verified against a
  `BEGIN ... PRIVATE KEY` header in trusted workspaces and reported as
  unverified warnings in untrusted ones; public certificates stay silent.
  The fix names the rotate-then-remove steps; key contents never reach a
  finding.
- **`security.npmrc-auth-token` (error)**: a literal `_authToken` or
  `_password` in any `.npmrc`. The finding never echoes the token value;
  the fix switches to the `${NPM_TOKEN}` environment variable.
- **`deps.requirements-unpinned` (warning)**: requirements.txt entries
  without a version constraint float with every install, so CI stops
  reproducing the environment you tested locally. The fix is a
  `python -m pip freeze` one-liner. Options, editables, comments, markers
  and direct URLs are respected.
- **`deps.non-registry-deps` (info)**: git refs, tarball URLs and moving
  dist-tags (`latest`, `next`) in package.json — lockfiles cannot pin them,
  so installs stop being reproducible. The `workspace:` protocol stays
  silent by design.
- **`node.entry-missing` (warning)**: `main`, `bin`, `exports` and `types`
  targets in package.json that do not exist on disk, reported with the
  manifest line. Extension-less paths resolve through the usual Node
  candidates; wildcard exports are skipped.
- **`vcs.lockfile-ignored` (warning)**: a lockfile covered by .gitignore —
  the reproducibility contract does not belong on the ignore list. The fix
  preview shows the corrected .gitignore with the offending rule removed.
- **`container.latest-tag` (warning)**: Dockerfile `FROM` without a tag or
  with `:latest`, listed per line. Digest pins and `scratch` are respected,
  and a registry port is never mistaken for a tag.
- **`container.env-secret` (warning)**: `ENV KEY=value` (and the legacy
  two-token form) with secret-looking key names — image configuration keeps
  ENV values forever, visible to everyone who can pull the image. Values
  never reach the finding.
- **`container.add-url` (info)**: remote `ADD` downloads — no layer cache,
  no checksum verification — with a `RUN curl` recipe as the fix.
- **`ci.secrets-in-workflow` (warning)**: literal values in workflow `env`
  blocks (workflow, job or step level) that look like credentials.
  `${{ secrets.* }}` references, numbers and cache keys stay silent, and
  the value itself never reaches the finding.
- **`ci.cache-hint` (hint)**: workflows that install dependencies with no
  `cache:` on the setup action and no `actions/cache` step get the
  one-line cache recipe, in the npm/pnpm/yarn/pip flavor that fits.
- **`repo.readme-stub` (info)**: a README under 200 meaningful characters,
  with a section recipe as the fix.

### Fixed

- The GitHub Actions starters (and the docs/ci.md sample) emitted invalid
  YAML — `branches: ain]` instead of `branches: [main]`. A regression test
  now pins the starter output.

## [0.9.0] — The Doctor Adds New Rounds — 2026-12-04

Three more checks join the doctor, each shipping a fix the user can act on
immediately: CI presence, the Docker build context, and editor conventions.
The check count grows from 36 to 39.

### Added

- **`ci.config-missing` (info)**: fires when a code project carries no
  recognized CI configuration — GitHub Actions, GitLab CI, CircleCI, Azure
  Pipelines, Bitbucket, Travis, Drone, Woodpecker or Jenkins — and the fix
  is a copyable GitHub Actions starter tailored to the workspace: the
  install command follows the detected package manager (`npm ci`,
  `pnpm install --frozen-lockfile`, `yarn --frozen-lockfile`), the test step
  appears only when a test script or a known framework exists, and Django
  projects get `python manage.py test`.
- **`container.dockerignore-missing` (warning)**: fires when a Dockerfile
  has no `.dockerignore` beside it (or at the workspace root). When the
  Dockerfile copies the whole context, the detail names `COPY . .`
  explicitly — that is how `.env` files, dependency folders and VCS history
  end up inside image layers. The fix carries a full `FixPreview`, so the
  suggested starter renders as a diff in the editor, the HTML dashboard and
  the Markdown report, tailored to the detected stack.
- **`repo.editorconfig-missing` (hint)**: fires when a code project has no
  root `.editorconfig`; the fix is a sensible starter whose indent sections
  follow the detected languages (4-space Python, 2-space JS/TS/JSON/YAML).
- Every new fix stays copy-only, exactly like the rest of DEVLOOM: nothing
  is ever written to the workspace.

## [0.8.0] — The Report You Can Share — 2026-12-04

A fourth export format lands: one self-contained HTML dashboard that carries
the whole verdict — score ring, severity bars, per-folder cards, detections,
findings with copyable fixes and colored diff previews, and the checks
table — in a single file you can attach to an issue, an e-mail or CI
artifacts and open in any browser, offline.

### Added

- **Single-file HTML report** (`core/report/html.ts`): a complete HTML
  document with every style inlined — no JavaScript, no web fonts, no
  images, no network requests. The SVG score ring, severity bars, detection
  chips, folder cards and checks table are pure markup, so the file renders
  identically everywhere; every dynamic value is escaped and `.env` values
  never reach the output.
- **`Devloom: Export Report (HTML)`**: the new command sits next to the
  JSON, Markdown and SARIF exports in the command palette, the sidebar
  title bar and the walkthrough, saving through the native dialog with a
  `devloom-report.html` default.
- **CLI learns `--format html`**: `node dist/cli.js analyze . --format html
-o report.html` produces the same dashboard headlessly, so CI pipelines
  can attach it as an artifact next to SARIF.
- Built from the merged multi-root result: folder attribution
  (`folder/file:line` in locations) and per-folder cards with
  score/grade/label appear exactly as in the editor, and the applied
  `.devloomrc.json` configuration gets its own section.

## [0.7.0] — One Verdict for Every Folder — 2026-12-04

Multi-root workspaces are first-class now: the doctor analyzes every
workspace folder, gives each one its own complete verdict and health score,
and publishes a single merged result in which every finding knows the
folder it belongs to.

### Added

- **Multi-root analysis**: Devloom: Analyze Workspace runs the full doctor
  in every workspace folder — each with its own `.devloomrc.json`,
  detections, trust handling and health score — and the extension publishes
  the merged aggregate. Single-folder workspaces behave exactly as before:
  merging one result is the identity function, with no folder fields set.
- **Folder attribution**: findings and check results in a merged result
  carry the owning folder's name, and locations render as
  `folder/file:line` in the sidebar, tooltips, Project Overview, Markdown
  and JSON reports. The Problems panel resolves diagnostics under each
  folder's own root, and Copy fix / Preview fix diff / Open Finding all
  resolve against the right folder.
- **Per-folder summaries** (`FolderSummary`): the sidebar grows a Folders
  section (files, score, grade per folder), the status bar tooltip lists
  per-folder scores, and merged JSON reports carry a `workspace.folders`
  array.
- **SARIF multi-run**: multi-root exports encode one SARIF run per folder —
  the standard representation of several roots — with folder-relative
  locations preserved; single-folder exports stay byte-identical to 0.6.0.
- The integration runner opens multi-root workspaces
  (`run.mjs <dir> [dir2 ...] [--out <dir>]`), and the packaged-VSIX test
  asserts folder attribution, per-folder summaries and diagnostics under
  every folder root inside real VS Code.

### Changed

- **Cardless release pipeline**: the Visual Studio Marketplace publish
  workflow is removed — its Azure DevOps sign-up requires regional payment
  verification (a bank card) and is unavailable in some regions. Releases
  ship automatically through GitHub Releases and the one-line installer;
  Open VSX remains one free token away, and its workflow now skips quietly
  with a warning while `OVSX_PAT` is unset, keeping CI green either way.

## [0.6.0] — Fixes You Can See — 2026-12-04

The roadmap promise lands: quick fixes that show the change before you copy
it. Every file-level fix now carries a before/after preview rendered in
VS Code's native diff editor — still copy-only, still never auto-applied.

### Added

- **Quick-fix code actions** on Devloom diagnostics: the lightbulb offers
  **Copy fix** (snippet to clipboard) and **Preview fix diff**, which opens
  the native diff editor with the current file on the left and the
  suggestion in a read-only `devloom-fix:` virtual document on the right.
  Missing files (a `.gitignore` that does not exist yet) diff against an
  empty virtual page, so the suggestion reads as a clean file creation.
  Nothing is ever written to the workspace — the extension has no write
  path, and the virtual document cannot be saved back over the target.
- **Copy-only fix previews in the core**: six findings attach a structured
  `FixPreview` (before/after content) to their fixes —
  `vcs.gitignore-missing` (full starter file), `vcs.env-not-ignored` and
  `vcs.dependencies-dir-not-ignored` (labelled append blocks on the existing
  `.gitignore`), `env.gitignore-env`, `env.example-missing` and
  `env.example-out-of-sync` (key-name-only templates; `.env` values never
  enter a preview).
- **GNU-compatible unified diff engine** (`core/report/diff.ts`,
  dependency-free): LCS hunks with three context lines, `-0,0` creation
  headers and `No newline at end of file` markers, verified against GNU
  diff itself; inputs too large for the LCS matrix fall back to a coarse
  block diff.
- **Diff previews in the reports**: the Markdown report (extension and CLI)
  embeds a fenced ```diff block under any fix that carries a preview,
  labelled copy-only; the JSON report passes the structured preview through
  untouched.
- **Sidebar integration**: findings with previews get their own inline
  **Preview fix diff** row action (`devloom-finding-haspreview`) and a
  tooltip note that the diff is a suggestion only.

### Changed

- Diagnostic-to-finding lookup matches by value (URI + range + message +
  code) instead of object identity, so quick fixes survive VS Code handing
  providers fresh diagnostic copies.
- `Devloom: Preview Fix Diff` is hidden from the command palette (it needs
  a finding argument); the packaged-VSIX integration run now proves the
  quick fixes and the diff tab end-to-end inside real VS Code, including
  that no workspace file changes.

## [0.5.0] — The Doctor Goes Everywhere — 2026-12-04

DEVLOOM leaves the editor: the same read-only core now ships as a
dependency-free headless CLI with SARIF export, so any CI can run the
doctor and any Security tab can display its verdict. DEVLOOM's own
repository runs the scan on itself and publishes the result to GitHub
Code Scanning.

### Added

- **Headless CLI** (`dist/cli.js`, built from `src/core` — the identical
  engine the extension runs): `node dist/cli.js analyze [path]` with
  `--format markdown|json|sarif|overview`, `--output`, `--fail-on
error|warning|info|hint|none` (CI-friendly exit codes: 0 clean, 1
  findings at/above threshold, 2 usage error), `--max-files`,
  `--max-read-chars`, `--help`, `--version`. Human summary on stderr,
  report on stdout or `--output`. Honors `.devloomrc.json` like the
  editor. Zero runtime dependencies.
- **SARIF 2.1.0 export** (`core/report/sarif.ts`): `tool.driver` DEVLOOM,
  one rule per finding id with category metadata, findings with a file
  become results with a physical location, severities mapped (info/hint →
  `note`). Workspace-level findings without a file path are omitted —
  GitHub requires a location per result — and both the CLI and the export
  command print exactly how many were omitted. Uploadable to GitHub Code
  Scanning, Azure DevOps, SonarQube.
- **`Devloom: Export Report (SARIF)`** command alongside JSON and
  Markdown, with the same save dialog flow and an explicit note when
  fileless findings were omitted.
- **Self-scan workflow** (`.github/workflows/devloom-scan.yml`): the
  doctor analyzes this repository on every push to `main` and on a weekly
  schedule, uploads SARIF to Code Scanning (`category: devloom`) and
  attaches the overview to the run summary. The repo itself scores 100/100
  A+ — its intentionally dirty test fixtures are excluded through a
  committed `.devloomrc.json`, dogfooding the 0.4.0 configuration feature.
- **Community templates**: structured issue forms (bug, feature with
  read-only/zero-dependency constraint checkboxes), a PR template with
  the architecture and security invariants as a checklist, and issue
  routing links.
- **CI guide** (`docs/ci.md`): copy-paste GitHub Actions recipes — report
  and fail-on-threshold, SARIF upload to Code Scanning, generic Node
  pipeline — plus full CLI reference.
- **Persian README** (`README.fa.md`): a complete, professional Persian
  translation with language switchers on both documents.

## [0.4.0] — The Living Doctor — 2026-11-30

DEVLOOM stops being a one-shot report: findings now live in the native
Problems panel, the verdict refreshes itself when the files that matter
change, and teams can tune the doctor through a committed `.devloomrc.json`.

### Added

- **Problems panel integration** (`devloom.problems.enabled`, default on):
  every finding that points at a file becomes a native diagnostic — source
  `Devloom`, the finding id as its code, severities mapped 1:1 — so the
  doctor's verdict sits next to compiler and linter output and works with
  the editor's problem navigation. Toggling the setting re-renders instantly.
- **Auto-refresh** (`devloom.analyze.autoRefresh`, default on): after the
  first analysis, a file watcher re-runs the doctor when files that can
  change the verdict change — package manifests, lockfiles, Python
  dependency files, tsconfig, compose files, Dockerfile, `.gitignore`,
  `.devloomrc.json`, Django settings, env markers. Deliberately quiet:
  two-second debounce, churn inside dependency/build trees ignored, never
  stacks on a running analysis, window-level progress instead of a
  notification, and no completion toast.
- **Workspace configuration file** (`.devloomrc.json`, parsed as JSONC):
  `rules` re-severities or silences checks (exact id, `family.*` wildcard
  or bare family; exact ids win), `ignore` drops findings under
  gitignore-style paths — and suppressed findings leave the health score
  too, so silencing a check actually improves the grade. Misconfiguration
  is loud: a broken file, unknown rule ids, invalid severities, non-string
  ignore entries and unknown top-level keys all become `rc.*` findings with
  copyable corrections.
- **Bundled JSON schema** for `.devloomrc.json` (`contributes.jsonValidation`):
  autocomplete and validation while editing the file, shipped inside the
  VSIX.
- **Honest reporting of configuration**: the JSON export gains
  `summary.configuration` (rules, ignore patterns, overridden, suppressed)
  and both the Markdown report and the Project Overview state how many
  findings were suppressed or re-severitied — a silenced doctor stays
  visible as a choice.
- The real-VS-Code integration test now also proves that `.devloomrc.json`
  is honored, that diagnostics reach the Problems panel, and that touching
  `package.json` triggers a silent re-analysis.

### Fixed

- The gitignore matcher now gives trailing `**` its real git meaning:
  `generated/**` matches files below the prefix (`generated/src/x.py`),
  not only directories. This also makes VCS hygiene checks more accurate
  for projects using `dir/**` patterns in `.gitignore`.

## [0.3.0] — Health Score & VCS Hygiene — 2026-11-29

The doctor now grades the whole workspace, protects secrets beyond the root
`.env`, audits repository hygiene, and teaches itself to new users through a
welcome walkthrough.

### Added

- **Workspace health score** (`core/doctor/score.ts`): a transparent 0–100
  score with letter grades (A+ to F) distilled from every finding — each
  error costs 12 points, warnings 5, info 1.5, hints 0.5, and every check
  that could not run costs 2. Surfaced in the status bar, the Project
  Overview, and both exported reports (`summary.health` in JSON).
- **Status bar health indicator**: `$(heart) Devloom 87/100` after every
  analysis, with the standard error/warning backgrounds for low scores, a
  Markdown tooltip and a `devloom.statusBar.enabled` escape hatch.
- **VCS hygiene checks** (`vcs.*`) backed by a new pure-core `.gitignore`
  matcher (anchoring, directory patterns, `*`, `**`, `!` negation, last
  match wins): missing `.gitignore` with a stack-aware starter fix,
  `.env` variants and nested env files that a plain `git add .` would
  commit (error — the root `.env` stays owned by `env.gitignore-env` so
  findings never duplicate), `node_modules`/`venv` present on disk but not
  ignored (warning), and OS junk files (`.DS_Store`, `Thumbs.db`,
  `desktop.ini`) tracked as per-file hints.
- **Repository hygiene checks** (`repo.*`): no README (warning), no license
  file with an "all rights reserved by default" explanation (hint), and a
  `package.json` without a `test` script that breaks `npm test`/CI
  conventions (info, with a copyable scripts block).
- **Welcome walkthrough** in Get Started (`contributes.walkthroughs`):
  four steps (run the doctor, review findings, track the score, export
  reports) with command links that a unit test validates against the
  real command registry.
- Dependency and CI refresh: eslint 10 (typescript-eslint 8.74), esbuild
  0.28, `@vscode/vsce` 4, and GitHub Actions bumps
  (checkout v7, setup-node v7, pnpm/action-setup v6, upload-artifact v7,
  action-gh-release v3). TypeScript stays on 5.x — the 6.x toolchain is
  outside the typescript-eslint peer range.

## [0.2.0] — Deeper Doctor — 2026-11-29

Three new check families (TypeScript config, Docker Compose, monorepo
hygiene), a public extension API and a real-VS-Code integration test that
exercises the packaged VSIX against real-world projects.

### Added

- **TypeScript configuration checks** (`tsconfig.*`): missing tsconfig while
  TypeScript files exist (with a full strict starter config as the fix),
  `strict` not enabled — resolved through local `extends` chains, external
  npm presets deliberately left unjudged — missing `extends` targets
  (error), `include` entries that match nothing, legacy `target` values,
  and a tolerant JSONC parser so commented configs parse correctly.
- **Docker Compose checks** (`compose.*`) backed by a real YAML parser:
  obsolete top-level `version` key, unpinned/`:latest` images, database and
  cache services publishing ports on all interfaces (with a
  `127.0.0.1:host:container` fix), hardcoded credentials in `environment`
  (error), missing required `env_file` references (object and list forms,
  `required: false` respected), and a graceful informational notice for
  templated (Jinja) compose files that cannot be parsed.
- **Monorepo hygiene checks** (`monorepo.*`): dead workspace globs, literal
  workspace paths without a `package.json` (error), duplicate package names
  across workspace packages (error), packages missing `name`/`version`,
  nested lockfiles from a different package manager than the root, and a
  publishable monorepo root without `"private": true`. Understands npm/yarn
  `workspaces`, `pnpm-workspace.yaml`, Lerna, Turborepo and Nx layouts,
  including `!exclusion` globs.
- **Public extension API**: `activate()` now returns `{ analyzer }`, typed
  as `DevloomApi`, so other extensions — and DEVLOOM's own integration
  suite — can observe analysis results without importing internals.
- **Integration test harness** (`pnpm test:vsix`,
  `test/integration/`): downloads a real VS Code, installs the packaged
  `.vsix` through its CLI, opens a real workspace, runs
  `Devloom: Analyze Workspace` and asserts on the published result. Used to
  validate this release against real open-source projects (cookiecutter-django
  render, MDN locallibrary, VueUse, Express).
- `yaml` (pure JavaScript) as the first runtime dependency, bundled by
  esbuild; the core still never imports `vscode`.

### Fixed

- **Django `SECRET_KEY` false positive** found by testing against
  cookiecutter-django: keys loaded through django-environ helpers
  (`env("DJANGO_SECRET_KEY")`, `Env(…)`, `environ[...]`) or
  `from os import environ` were reported as "not defined". DEVLOOM now
  recognizes every environment-backed assignment style, and the
  "not defined" warning only fires when no assignment exists at all.

[0.3.0]: https://github.com/Abolfazlrwm/Devloom/releases/tag/v0.3.0
[0.2.0]: https://github.com/Abolfazlrwm/Devloom/releases/tag/v0.2.0
[0.1.1]: https://github.com/Abolfazlrwm/Devloom/releases/tag/v0.1.1
[0.1.0]: https://github.com/Abolfazlrwm/Devloom/releases/tag/v0.1.0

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
