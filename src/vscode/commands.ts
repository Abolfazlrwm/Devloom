import * as vscode from 'vscode';
import { COMMAND_SPECS, type CommandId } from '../core/commands';
import type { Finding } from '../core/types';
import type { AnalyzerService } from './analyzerService';
import { exportReport } from './reportExport';
import type { DevloomTree } from './tree';

export interface DevloomServices {
  analyzer: AnalyzerService;
  tree: DevloomTree;
}

type HandlerFactory = (
  context: vscode.ExtensionContext,
  services: DevloomServices,
) => (...args: unknown[]) => unknown;

function asFinding(arg: unknown): Finding | undefined {
  if (typeof arg !== 'object' || arg === null) return undefined;
  const candidate = arg as Partial<Finding>;
  return typeof candidate.id === 'string' && typeof candidate.title === 'string'
    ? (candidate as Finding)
    : undefined;
}

/**
 * Handlers for every command declared in `COMMAND_SPECS`. The `Record`
 * key type makes adding a spec without a handler a compile-time error.
 */
const handlers: Record<CommandId, HandlerFactory> = {
  'devloom.projectOverview': (_context, services) => () => {
    const folder = vscode.workspace.workspaceFolders?.[0];
    const workspaceName = folder ? folder.name : 'no folder opened';
    const result = services.analyzer.result;
    if (result === undefined) {
      void vscode.window.showInformationMessage(
        `DEVLOOM — Workspace: ${workspaceName}. Run Devloom: Analyze Workspace for a full checkup.`,
      );
      return;
    }
    const { languages, packageManagers, frameworks } = result.context.detections;
    const summary = [
      `Workspace: ${workspaceName}`,
      `Languages: ${languages.map((l) => l.name).join(', ') || 'none'}`,
      `Package managers: ${packageManagers.map((p) => p.name).join(', ') || 'none'}`,
      `Frameworks: ${frameworks.map((f) => f.name).join(', ') || 'none'}`,
      `Findings: ${result.findings.length}`,
    ].join(' | ');
    void vscode.window.showInformationMessage(`DEVLOOM — ${summary}`);
  },
  'devloom.analyzeWorkspace': (_context, services) => () =>
    services.analyzer.analyze(vscode.workspace.workspaceFolders?.[0], vscode.workspace.isTrusted),
  'devloom.openFinding': () => (arg) => {
    const finding = asFinding(arg);
    if (finding === undefined) {
      void vscode.window.showWarningMessage('Devloom: no finding was selected.');
      return;
    }
    if (finding.file === undefined) {
      void vscode.window.showInformationMessage(
        `Devloom: ${finding.title}${finding.detail !== undefined ? ` — ${finding.detail}` : ''}`,
      );
      return;
    }
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (folder === undefined) {
      void vscode.window.showWarningMessage('Devloom: open the workspace folder first.');
      return;
    }
    const uri = vscode.Uri.joinPath(folder.uri, finding.file);
    const options: vscode.TextDocumentShowOptions = {};
    if (finding.line !== undefined) {
      const position = new vscode.Position(Math.max(0, finding.line - 1), 0);
      options.selection = new vscode.Range(position, position);
    }
    void vscode.window
      .showTextDocument(uri, options)
      .then(undefined, () =>
        vscode.window.showWarningMessage(`Devloom: could not open ${finding.file}.`),
      );
  },
  'devloom.copyFix': () => (arg) => {
    const finding = asFinding(arg);
    const text = finding?.fix?.text;
    if (finding === undefined || text === undefined) {
      void vscode.window.showWarningMessage('Devloom: this finding has no copyable fix.');
      return;
    }
    void vscode.env.clipboard
      .writeText(text)
      .then(
        () => vscode.window.showInformationMessage('Devloom: fix copied to clipboard.'),
        () => vscode.window.showErrorMessage('Devloom: could not copy to clipboard.'),
      );
  },
  'devloom.exportReportJson': (_context, services) => () => exportReport(services.analyzer, 'json'),
  'devloom.exportReportMarkdown': (_context, services) => () =>
    exportReport(services.analyzer, 'markdown'),
};

/** Registers every DEVLOOM command with VS Code. */
export function registerCommands(
  context: vscode.ExtensionContext,
  services: DevloomServices,
): void {
  for (const spec of COMMAND_SPECS) {
    const handler = handlers[spec.id](context, services);
    context.subscriptions.push(vscode.commands.registerCommand(spec.id, handler));
  }
}
