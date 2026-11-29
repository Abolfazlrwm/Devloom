import * as vscode from 'vscode';
import { analyzeWorkspace } from '../core/analyzer/analyze';
import type { AnalysisResult } from '../core/types';
import { loadAnalysisConfig } from './config';
import { VsCodeFileReader } from './fileReader';

/** Options for an analysis run. */
export interface AnalyzeOptions {
  /**
   * Silent mode (used by auto-refresh): window-level progress instead of
   * a notification and no completion toast.
   */
  silent?: boolean;
}

/**
 * Runs workspace analyses on demand, reports progress through VS Code,
 * supports cancellation, and publishes the latest result to subscribers
 * (the tree view, the Problems panel, report export, ...).
 */
export class AnalyzerService implements vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<AnalysisResult>();
  readonly onDidChangeResult = this.emitter.event;

  private current: AnalysisResult | undefined;
  private running = false;
  private lastFolder: vscode.WorkspaceFolder | undefined;

  get result(): AnalysisResult | undefined {
    return this.current;
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** Folder the latest result was produced from, for subscribers. */
  get folder(): vscode.WorkspaceFolder | undefined {
    return this.lastFolder;
  }

  async analyze(
    folder: vscode.WorkspaceFolder | undefined,
    trusted: boolean,
    options: AnalyzeOptions = {},
  ): Promise<AnalysisResult | undefined> {
    if (folder === undefined) {
      if (!options.silent) {
        void vscode.window.showWarningMessage('Devloom: Open a folder first, then analyze it.');
      }
      return undefined;
    }
    if (this.running) {
      if (!options.silent) {
        void vscode.window.showWarningMessage('Devloom: An analysis is already running.');
      }
      return undefined;
    }

    this.running = true;
    try {
      const result = await this.runWithProgress(folder, trusted, options.silent === true);
      if (result !== undefined) {
        this.current = result;
        this.lastFolder = folder;
        this.emitter.fire(result);
        if (!options.silent) this.announce(result);
      }
      return result;
    } finally {
      this.running = false;
    }
  }

  /**
   * Severity-aware completion toast with a Show Findings action that
   * focuses the DEVLOOM panel.
   */
  private announce(result: AnalysisResult): void {
    const counts: Record<'error' | 'warning' | 'info' | 'hint', number> = {
      error: 0,
      warning: 0,
      info: 0,
      hint: 0,
    };
    for (const finding of result.findings) counts[finding.severity] += 1;
    const parts: string[] = [
      `${counts.error} ${counts.error === 1 ? 'error' : 'errors'}`,
      `${counts.warning} ${counts.warning === 1 ? 'warning' : 'warnings'}`,
    ];
    if (counts.info > 0) parts.push(`${counts.info} info`);
    if (counts.hint > 0) parts.push(`${counts.hint} hints`);
    const failed = result.checkResults.filter((check) => check.error !== undefined).length;
    const suffix = failed > 0 ? ` ${failed} check${failed === 1 ? '' : 's'} could not run.` : '';
    const summary =
      result.findings.length === 0
        ? `no findings — workspace looks healthy.${suffix}`
        : `${result.findings.length} findings (${parts.join(', ')}).${suffix}`;

    const show =
      counts.error > 0
        ? vscode.window.showErrorMessage
        : counts.warning > 0
          ? vscode.window.showWarningMessage
          : vscode.window.showInformationMessage;
    const needsAction = result.findings.length > 0;
    const message = `Devloom: analysis finished, ${summary}`;
    const promise = needsAction
      ? show(message, 'Show Findings')
      : show(message, 'Project Overview');
    void promise.then((choice) => {
      if (choice === 'Show Findings') {
        void vscode.commands.executeCommand('devloom.overview.focus');
      } else if (choice === 'Project Overview') {
        void vscode.commands.executeCommand('devloom.projectOverview');
      }
    });
  }

  private async runWithProgress(
    folder: vscode.WorkspaceFolder,
    trusted: boolean,
    silent: boolean,
  ): Promise<AnalysisResult | undefined> {
    return vscode.window.withProgress(
      {
        location: silent ? vscode.ProgressLocation.Window : vscode.ProgressLocation.Notification,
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
