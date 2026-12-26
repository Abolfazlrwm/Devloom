# Running DEVLOOM in CI

The extension ships a headless CLI built from the exact same core the VS
Code extension uses — zero runtime dependencies, no editor required. Add
the doctor to any pipeline in three steps.

## The CLI

```bash
node dist/cli.js analyze [path] [options]
```

| Option             | Values                                          | Default    |
| ------------------ | ----------------------------------------------- | ---------- |
| `--format, -f`     | `markdown`, `json`, `sarif`, `overview`, `html` | `markdown` |
| `--output, -o`     | a file path (stdout otherwise)                  | —          |
| `--fail-on`        | `error`, `warning`, `info`, `hint`, `none`      | `error`    |
| `--baseline, -b`   | an earlier DEVLOOM JSON report                  | —          |
| `--max-files`      | positive integer                                | core limit |
| `--max-read-chars` | positive integer                                | core limit |

Exit codes: `0` clean (below the threshold) · `1` findings at/above the
threshold · `2` usage error or crash. A human-readable summary (counts,
health score, SARIF notes) always goes to stderr, the report to stdout or
`--output`, so piping stays clean.

The analysis is read-only by contract and honors a committed
[`.devloomrc.json`](../README.md#configuration) exactly like the extension.

## Adopting DEVLOOM on an existing codebase (baselines)

A mature repository usually starts with findings nobody can fix in one go,
and a gate that is red from day one tends to be switched off. A baseline
records today's findings so CI fails only on **new** ones:

```bash
# Once: record the current state and commit it.
node dist/cli.js analyze . --format json -o devloom-baseline.json --fail-on none
git add devloom-baseline.json

# In CI: only findings missing from the baseline count toward --fail-on.
node dist/cli.js analyze . --baseline devloom-baseline.json --fail-on warning
```

How matching works:

- A finding is identified by its check id, folder, file and title. Line
  numbers are ignored, so unrelated edits that move a finding do not make
  it "new".
- Matching is one-for-one: if the baseline holds one instance of a finding
  and the current run has two, one of them is new.
- Reports still contain **every** finding. The baseline controls which ones
  count toward the exit code. stderr summarizes `N new, M known, K resolved`
  and lists each new finding. JSON also includes the comparison below.
- An unreadable or malformed baseline (or a SARIF file passed by mistake)
  is a usage error (exit `2`), never a silent pass.

Regenerate the baseline whenever you fix findings, so "resolved" entries
do not linger and mask a regression later.

### Read a comparison in JSON

Use a separate output file so that the baseline stays available for the next run:

```bash
node dist/cli.js analyze . --baseline devloom-baseline.json --format json -o current.json
```

With a baseline, `summary.baseline` describes the comparison. For example:

```json
{ "new": 1, "known": 2, "resolved": 1, "newIndexes": [2] }
```

Here the **third** item in `findings` is new. The two other items are known,
while one older finding no longer occurs. `newIndexes` are zero-based indexes
into the full `findings` array, in report order. Duplicates are matched one
at a time. You can reuse the full report as the next baseline.

Without `--baseline` the JSON shape is unchanged. An output that refers to
the baseline itself, even through another hard link, is a usage error (exit `2`).
A UTF-8 byte order mark at the start of a baseline is accepted.

## GitHub Actions: report + fail the build

```yaml
name: DEVLOOM

on:
  push:
    branches: [main]
  pull_request:

jobs:
  doctor:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: pnpm/action-setup@v6
        with: { version: 9.15.9 }
      - uses: actions/setup-node@v7
        with: { node-version: 24, cache: pnpm }
      - run: npm install -g pnpm@9.15.9 && pnpm install --frozen-lockfile
      - run: pnpm build
      - name: Run the doctor
        run: node dist/cli.js analyze . --format markdown
      # Fails the build on errors (default). Use --fail-on warning to be strict.
```

## GitHub Actions: findings in the Security tab (SARIF)

Upload the SARIF report to Code Scanning and every finding becomes a
code-scanning alert with the finding id as its rule:

```yaml
- name: Run the doctor
  run: node dist/cli.js analyze . --format sarif --output devloom.sarif --fail-on none
- uses: github/codeql-action/upload-sarif@v3
  with:
    sarif_file: devloom.sarif
    category: devloom
- name: Attach the overview to the run summary
  run: node dist/cli.js analyze . --format overview >> "$GITHUB_STEP_SUMMARY"
```

This repository runs exactly that pipeline on itself — see
`.github/workflows/devloom-scan.yml` (weekly sweep included) and the
DEVLOOM tool page under Security → Code scanning.

Notes on SARIF:

- SARIF 2.1.0, `tool.driver` is `DEVLOOM` with the extension version; each
  distinct finding id becomes a rule with its category metadata.
- Findings that point at a file become results with a physical location
  (workspace-relative path, 1-based line). Workspace-level findings
  without a file path are **omitted** — GitHub requires every result to
  carry a location, and the CLI prints how many were omitted on stderr so
  the loss is never silent.
- `info` and `hint` severities map to the SARIF `note` level.

## Any other CI (GitLab, Jenkins, ...)

The CLI is plain Node: install, build, run.

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm build
node dist/cli.js analyze . --format json -o devloom-report.json --fail-on warning
```
