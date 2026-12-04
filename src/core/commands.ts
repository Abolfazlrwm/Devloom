/**
 * Central registry of DEVLOOM command metadata.
 *
 * This is the single source of truth for command identifiers and titles. The
 * VS Code layer (`src/vscode/commands.ts`) registers handlers for every spec
 * listed here, and `package.json` must declare the same ids under
 * `contributes.commands` and `activationEvents` (enforced by
 * `test/commands.test.ts`).
 */
export interface CommandSpec {
  /** VS Code command identifier, always prefixed with `devloom.` */
  id: string;
  /** Human-readable command title, always prefixed with `Devloom: ` */
  title: string;
}

export const COMMAND_SPECS = [
  { id: 'devloom.projectOverview', title: 'Devloom: Project Overview' },
  { id: 'devloom.analyzeWorkspace', title: 'Devloom: Analyze Workspace' },
  { id: 'devloom.openFinding', title: 'Devloom: Open Finding' },
  { id: 'devloom.copyFix', title: 'Devloom: Copy Fix' },
  { id: 'devloom.fixPreview', title: 'Devloom: Preview Fix Diff' },
  { id: 'devloom.exportReportJson', title: 'Devloom: Export Report (JSON)' },
  { id: 'devloom.exportReportMarkdown', title: 'Devloom: Export Report (Markdown)' },
  { id: 'devloom.exportReportSarif', title: 'Devloom: Export Report (SARIF)' },
  { id: 'devloom.exportReportHtml', title: 'Devloom: Export Report (HTML)' },
  { id: 'devloom.aiConfigure', title: 'Devloom: Configure AI Assistant' },
  { id: 'devloom.aiExplainFinding', title: 'Devloom: Explain Finding with AI' },
] as const satisfies readonly CommandSpec[];

export type CommandId = (typeof COMMAND_SPECS)[number]['id'];
