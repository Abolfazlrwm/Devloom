# Review the findings

Every finding lands in the **DEVLOOM** sidebar, sorted by severity:

- **ERROR** — will break things (secrets at risk, DEBUG=True, broken workspaces)
- **WARNING** — worth fixing soon
- **INFO / HINT** — polish and convention

Click a finding to jump straight to its `file:line`. Many findings ship a
**copyable fix** — use the copy action in the row and paste it wherever it
belongs. DEVLOOM never applies a fix for you: you stay in control.

Findings that would change a file go one step further: the same row (and the
lightbulb in the Problems panel) offers **Preview fix diff**, opening the
native diff editor — your file on the left, the suggestion in a read-only
virtual document on the right. Read it, copy the lines you want, close it;
nothing is ever written.

Want a second opinion? The optional AI assistant (bring your own OpenAI key)
explains a finding in plain language — it only ever sees finding metadata,
never file contents or environment values.
