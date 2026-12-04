import * as vscode from 'vscode';
import { computeHealthScore } from '../core/doctor/score';
import type { AnalysisResult } from '../core/types';

/**
 * Status bar entry that surfaces the workspace health score after every
 * analysis. Clicking it opens the Project Overview. Hidden until the first
 * analysis finishes and disableable through `devloom.statusBar.enabled`.
 */
export class HealthStatusBar implements vscode.Disposable {
  private readonly item: vscode.StatusBarItem;
  private readonly configListener: vscode.Disposable;
  private result: AnalysisResult | undefined;

  constructor() {
    this.item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    this.item.name = 'Devloom Workspace Health';
    this.item.command = 'devloom.projectOverview';
    this.configListener = vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('devloom.statusBar.enabled')) this.render();
    });
    this.render();
  }

  /** Called with the latest analysis result (or undefined to hide). */
  setResult(result: AnalysisResult | undefined): void {
    this.result = result;
    this.render();
  }

  private render(): void {
    const enabled = vscode.workspace
      .getConfiguration('devloom')
      .get<boolean>('statusBar.enabled', true);
    if (!enabled || this.result === undefined) {
      this.item.hide();
      return;
    }

    const failed = this.result.checkResults.filter((check) => check.error !== undefined).length;
    const health = computeHealthScore(this.result.findings, failed);
    this.item.text = `$(heart) Devloom ${health.score}/100`;
    const perFolder = this.result.folders
      ?.map((folder) => `${folder.name}: ${folder.health.score}/100 (${folder.health.grade})`)
      .join(' · ');
    this.item.tooltip = new vscode.MarkdownString(
      [
        `**DEVLOOM — Workspace Doctor**`,
        '',
        `Health score: **${health.score}/100 (${health.grade})** — ${health.label}`,
        perFolder !== undefined && perFolder !== '' ? perFolder : '',
        `${this.result.findings.length} finding(s) after scanning ${this.result.context.files.length} files`,
        failed > 0 ? `${failed} check(s) could not run` : '',
        '',
        '_Click to open the Project Overview._',
      ]
        .filter((line) => line !== '')
        .join('\n'),
    );

    // Standard VS Code status colors: red background for critical scores,
    // yellow background for shaky ones.
    if (health.score < 60) {
      this.item.backgroundColor = new vscode.ThemeColor('statusBarItem.errorBackground');
    } else if (health.score < 80) {
      this.item.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
    } else {
      this.item.backgroundColor = undefined;
    }
    this.item.show();
  }

  dispose(): void {
    this.configListener.dispose();
    this.item.dispose();
  }
}
