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
import { DevloomTree } from './vscode/tree';

export function activate(context: vscode.ExtensionContext): void {
  const tree = new DevloomTree();
  const analyzer = new AnalyzerService();
  const ai = new AiService(context.secrets, context.globalState);
  const services = { analyzer, tree, ai };

  context.subscriptions.push(
    vscode.window.registerTreeDataProvider('devloom.overview', tree),
    analyzer,
    analyzer.onDidChangeResult((result) => tree.setResult(result)),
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
