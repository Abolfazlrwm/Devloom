# Export the report

Share the full diagnosis with teammates or paste it into a PR:

- **Devloom: Export Report (JSON)** — machine-readable, includes the health
  score, detections and every finding with its fix
- **Devloom: Export Report (Markdown)** — human-friendly, rendered as a
  document with severity tables and code blocks for fixes
- **Devloom: Export Report (HTML)** — one self-contained dashboard file:
  score ring, severity bars, per-folder cards and colored diff previews.
  No JavaScript and no external assets, so it opens in any browser —
  perfect for attaching to an issue, an e-mail or CI artifacts.

All of these run from the command palette or the sidebar menu and are also
available programmatically through the public extension API. The CLI
produces the same formats headlessly:
`node dist/cli.js analyze . --format html -o report.html`.
