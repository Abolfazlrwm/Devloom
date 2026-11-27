/**
 * DEVLOOM — Workspace Doctor — extension entry point.
 *
 * This file is intentionally thin. All analysis logic lives in framework-free
 * modules under `src/core` (no `vscode` imports), and VS Code glue code lives
 * under `src/vscode`. Commands and views are registered starting with roadmap
 * step 2.
 */

export function activate(): void {
  // Nothing to register yet.
}

export function deactivate(): void {
  // Nothing to clean up yet.
}
