import * as vscode from 'vscode';
import { analyzeWorkspace } from '../core/analyzer/analyze';
import { mergeAnalysisResults } from '../core/analyzer/merge';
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

/** One analyzed workspace folder with its own full verdict. */
export interface FolderAnalysis {
  folder: vscode.WorkspaceFolder;
  result: AnalysisResult;
}

/**
 * Runs workspace analyses on demand, reports progress through VS Code,
 * supports cancellation, and publishes the latest result to subscribers
 * (the tree view, the Problems panel, report export, ...).
 *
 * Multi-root workspaces are analyzed folder by folder: every folder gets a
 * complete, independent analysis with its own `.devloomrc.json`, detections
 * and health score, and the published result is the merged aggregate —
 * every finding carries the folder name it belongs to.
 */
export class AnalyzerService implements vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<AnalysisResult>();
  readonly onDidChangeResult = this.emitter.event;

  private current: AnalysisResult | undefined;
  private parts: FolderAnalysis[] = [];
  private running = false;

  get result(): AnalysisResult | undefined {
    return this.current;
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** Per-folder verdicts of the latest run, in workspace order. */
  get folders(): readonly FolderAnalysis[] {
    return this.parts;
  }

  async analyze(
    folders: readonly vscode.WorkspaceFolder[],
    trusted: boolean,
    options: AnalyzeOptions = {},
  ): Promise<AnalysisResult | undefined> {
    if (folders.length === 0) {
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
      const merged = await this.runAll(folders, trusted, options.silent === true);
      if (merged !== undefined) {
        this.current = merged.result;
        this.parts = merged.parts;
        this.emitter.fire(merged.result);
        if (!options.silent) this.announce(merged.result, merged.parts.length);
      }
      return merged?.result;
    } finally {
      this.running = false;
    }
  }

  /**
   * Severity-aware completion toast with a Show Findings action that
   * focuses the DEVLOOM panel.
   */
  private announce(result: AnalysisResult, folderCount: number): void {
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
    const failedNote =
      failed > 0 ? ` ${failed} check${failed === 1 ? '' : 's'} could not run.` : '';
    const scope = folderCount === 1 ? '' : ` across ${folderCount} folders`;
    const summary =
      result.findings.length === 0
        ? `no findings — workspace looks healthy.${failedNote}`
        : `${result.findings.length} findings (${parts.join(', ')})${scope}.${failedNote}`;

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

  /**
   * Analyzes every folder in order and merges the verdicts. Progress is
   * reported per folder; a cancellation aborts the current folder and skips
   * the remaining ones.
   */
  private async runAll(
    folders: readonly vscode.WorkspaceFolder[],
    trusted: boolean,
    silent: boolean,
  ): Promise<{ result: AnalysisResult; parts: FolderAnalysis[] } | undefined> {
    const multiRoot = folders.length > 1;
    return vscode.window.withProgress(
      {
        location: silent ? vscode.ProgressLocation.Window : vscode.ProgressLocation.Notification,
        title: multiRoot
          ? `Devloom: Analyzing ${folders.length} folders`
          : 'Devloom: Analyzing workspace',
        cancellable: true,
      },
      async (progress, token) => {
        const controller = new AbortController();
        const subscription = token.onCancellationRequested(() => controller.abort());
        try {
          const parts: FolderAnalysis[] = [];
          for (const folder of folders) {
            if (controller.signal.aborted) {
              void vscode.window.showInformationMessage('Devloom: Analysis cancelled.');
              return undefined;
            }
            const report = (message: string, increment?: number) => {
              progress.report({
                message: multiRoot ? `[${folder.name}] ${message}` : message,
                ...(multiRoot || increment === undefined ? {} : { increment }),
              });
            };
            const fs = new VsCodeFileReader(folder.uri);
            const result = await analyzeWorkspace({
              root: folder.uri.fsPath,
              workspaceName: folder.name,
              trusted,
              fs,
              config: loadAnalysisConfig(),
              signal: controller.signal,
              onProgress: report,
            });
            parts.push({ folder, result });
          }

          const workspaceName =
            vscode.workspace.name ?? folders.map((folder) => folder.name).join(' + ');
          return {
            result: mergeAnalysisResults(
              parts.map((part) => part.result),
              workspaceName,
            ),
            parts,
          };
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
