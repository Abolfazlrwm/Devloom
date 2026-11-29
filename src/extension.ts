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
import { DevloomTree } from './vscode/tree';

export function activate(context: vscode.ExtensionContext): void {
  const tree = new DevloomTree();
  const analyzer = new AnalyzerService();
  const ai = new AiService(context.secrets, context.globalState);
  const documents = new DevloomDocuments(() => analyzer.result);
  const services = { analyzer, tree, ai, documents };

  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider('devloom-report', documents),
    documents,
    analyzer,
    analyzer.onDidChangeResult((result) => {
      tree.setResult(result);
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
}

export function deactivate(): void {
  // AnalyzerService disposes itself through the extension subscriptions.
}
