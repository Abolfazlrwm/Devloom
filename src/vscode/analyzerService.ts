import * as vscode from 'vscode';
import { analyzeWorkspace } from '../core/analyzer/analyze';
import type { AnalysisResult } from '../core/types';
import { loadAnalysisConfig } from './config';
import { VsCodeFileReader } from './fileReader';

/**
 * Runs workspace analyses on demand, reports progress through VS Code,
 * supports cancellation, and publishes the latest result to subscribers
 * (the tree view, report export, ...).
 */
export class AnalyzerService implements vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<AnalysisResult>();
  readonly onDidChangeResult = this.emitter.event;

  private current: AnalysisResult | undefined;
  private running = false;

  get result(): AnalysisResult | undefined {
    return this.current;
  }

  get isRunning(): boolean {
    return this.running;
  }

  async analyze(
    folder: vscode.WorkspaceFolder | undefined,
    trusted: boolean,
  ): Promise<AnalysisResult | undefined> {
    if (folder === undefined) {
      void vscode.window.showWarningMessage('Devloom: Open a folder first, then analyze it.');
      return undefined;
    }
    if (this.running) {
      void vscode.window.showWarningMessage('Devloom: An analysis is already running.');
      return undefined;
    }

    this.running = true;
    try {
      const result = await this.runWithProgress(folder, trusted);
      if (result !== undefined) {
        this.current = result;
        this.emitter.fire(result);
        const counts = { error: 0, warning: 0, info: 0, hint: 0 };
        for (const finding of result.findings) counts[finding.severity] += 1;
        const parts = [
          `${counts.error} ${counts.error === 1 ? 'error' : 'errors'}`,
          `${counts.warning} ${counts.warning === 1 ? 'warning' : 'warnings'}`,
        ];
        if (counts.info > 0) parts.push(`${counts.info} info`);
        if (counts.hint > 0) parts.push(`${counts.hint} hints`);
        const summary =
          result.findings.length === 0
            ? 'no findings — workspace looks healthy.'
            : `${result.findings.length} findings (${parts.join(', ')}).`;
        void vscode.window.showInformationMessage(`Devloom: analysis finished, ${summary}`);
      }
      return result;
    } finally {
      this.running = false;
    }
  }

  private async runWithProgress(
    folder: vscode.WorkspaceFolder,
    trusted: boolean,
  ): Promise<AnalysisResult | undefined> {
    return vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Devloom: Analyzing workspace',
        cancellable: true,
      },
      async (progress, token) => {
        const controller = new AbortController();
        const subscription = token.onCancellationRequested(() => controller.abort());
        try {
          const fs = new VsCodeFileReader(folder.uri);
          return await analyzeWorkspace({
            root: folder.uri.fsPath,
            workspaceName: folder.name,
            trusted,
            fs,
            config: loadAnalysisConfig(),
            signal: controller.signal,
            onProgress: (message, increment) => {
              progress.report({ message, increment: increment ?? 0 });
            },
          });
        } catch (error) {
          if (controller.signal.aborted) {
            void vscode.window.showInformationMessage('Devloom: Analysis cancelled.');
            return undefined;
          }
          const message = error instanceof Error ? error.message : String(error);
          void vscode.window.showErrorMessage(`Devloom: analysis failed. ${message}`);
          return undefined;
        } finally {
          subscription.dispose();
        }
      },
    );
  }

  dispose(): void {
    this.emitter.dispose();
  }
}
