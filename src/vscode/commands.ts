import * as vscode from 'vscode';
import { COMMAND_SPECS, type CommandId } from '../core/commands';
import type { AnalyzerService } from './analyzerService';
import type { DevloomTree } from './tree';

export interface DevloomServices {
  analyzer: AnalyzerService;
  tree: DevloomTree;
}

type HandlerFactory = (
  context: vscode.ExtensionContext,
  services: DevloomServices,
) => (...args: never[]) => unknown;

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
};

/** Registers every DEVLOOM command with VS Code. */
export function registerCommands(context: vscode.ExtensionContext, services: DevloomServices): void {
  for (const spec of COMMAND_SPECS) {
    const handler = handlers[spec.id](context, services);
    context.subscriptions.push(vscode.commands.registerCommand(spec.id, handler));
  }
}
