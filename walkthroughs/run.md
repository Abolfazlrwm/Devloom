# Run the doctor

DEVLOOM reads your workspace and diagnoses environment problems: missing
lockfiles, unsafe `.env` handling, Django settings risks, tsconfig gaps,
Docker Compose pitfalls, monorepo wiring and more.

**It is strictly read-only** — files are never modified and shell commands
are never executed. Nothing leaves your machine.

[Run Workspace Doctor](command:devloom.analyzeWorkspace)

The analysis runs with progress reporting and can be cancelled at any time.
Results appear in the DEVLOOM activity bar view.
