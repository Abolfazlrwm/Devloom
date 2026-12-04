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
import { DevloomCodeActions } from './vscode/codeActions';
import { registerCommands } from './vscode/commands';
import { DevloomDiagnostics } from './vscode/diagnostics';
import { DevloomDocuments } from './vscode/documents';
import { FixPreviewProvider } from './vscode/fixPreview';
import { HealthStatusBar } from './vscode/statusBar';
import { DevloomTree } from './vscode/tree';
import { AutoRefreshWatcher } from './vscode/watcher';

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
  const diagnostics = new DevloomDiagnostics();
  const watcher = new AutoRefreshWatcher(analyzer);
  const fixPreviews = new FixPreviewProvider();
  const codeActions = new DevloomCodeActions(diagnostics);
  const services = { analyzer, tree, ai, documents, fixPreviews };

  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider('devloom-report', documents),
    documents,
    vscode.workspace.registerTextDocumentContentProvider('devloom-fix', fixPreviews),
    fixPreviews,
    vscode.languages.registerCodeActionsProvider(DevloomCodeActions.SELECTOR, codeActions, {
      providedCodeActionKinds: DevloomCodeActions.providedKinds,
    }),
    statusBar,
    diagnostics,
    watcher,
    analyzer,
    analyzer.onDidChangeResult((result) => {
      tree.setResult(result);
      statusBar.setResult(result);
      documents.refreshOverview();
      diagnostics.update(analyzer.folder, result);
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
