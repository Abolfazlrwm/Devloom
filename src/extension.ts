/**
 * DEVLOOM — Workspace Doctor — extension entry point.
 *
 * This file is intentionally thin. All analysis logic lives in framework-free
 * modules under `src/core` (no `vscode` imports), and VS Code glue code lives
 * under `src/vscode`.
 */

import * as vscode from 'vscode';
import { AiService } from './vscode/aiService';
import { AnalyzerService } from './vscode/analyzerService';
import { registerCommands } from './vscode/commands';
import { DevloomDocuments } from './vscode/documents';
import { HealthStatusBar } from './vscode/statusBar';
import { DevloomTree } from './vscode/tree';

/**
 * Public extension API, returned from `activate` so other extensions and the
 * integration test suite can observe analysis results without touching
 * internal modules.
 */
export interface DevloomApi {
  /** Runs (or reads) workspace analyses; exposes the latest result. */
  analyzer: AnalyzerService;
}

export function activate(context: vscode.ExtensionContext): DevloomApi {
  const tree = new DevloomTree();
  const analyzer = new AnalyzerService();
  const ai = new AiService(context.secrets, context.globalState);
  const documents = new DevloomDocuments(() => analyzer.result);
  const statusBar = new HealthStatusBar();
  const services = { analyzer, tree, ai, documents };

  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider('devloom-report', documents),
    documents,
    statusBar,
    analyzer,
    analyzer.onDidChangeResult((result) => {
      tree.setResult(result);
      statusBar.setResult(result);
      documents.refreshOverview();
      void vscode.commands.executeCommand('setContext', 'devloom.hasResult', true);
      void vscode.commands.executeCommand(
        'setContext',
        'devloom.isHealthy',
        result.findings.length === 0,
      );
    }),
    vscode.workspace.onDidGrantWorkspaceTrust(() => {
      void vscode.window.showInformationMessage(
        'Devloom: workspace trust granted. Re-run the analysis to refresh results.',
      );
    }),
  );

  registerCommands(context, services);

  return { analyzer };
}

export function deactivate(): void {
  // AnalyzerService disposes itself through the extension subscriptions.
}
