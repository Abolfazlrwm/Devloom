import * as vscode from 'vscode';
import type { AnalyzerService } from './analyzerService';
import { buildJsonReport } from '../core/report/json';
import { buildMarkdownReport } from '../core/report/markdown';

/**
 * Exports the latest analysis result as a JSON or Markdown file.
 * The user picks the destination through the native save dialog.
 */
export async function exportReport(
  analyzer: AnalyzerService,
  format: 'json' | 'markdown',
): Promise<void> {
  const result = analyzer.result;
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (result === undefined || folder === undefined) {
    void vscode.window.showWarningMessage('Devloom: run an analysis before exporting a report.');
    return;
  }

  const content =
    format === 'json' ? buildJsonReport(result) : buildMarkdownReport(result);
  const extension = format === 'json' ? 'json' : 'md';
  const target = await vscode.window.showSaveDialog({
    defaultUri: vscode.Uri.joinPath(folder.uri, `devloom-report.${extension}`),
    filters:
      format === 'json'
        ? { 'DEVLOOM report (JSON)': ['json'] }
        : { 'DEVLOOM report (Markdown)': ['md'] },
  });
  if (target === undefined) return;

  try {
    await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(content));
    void vscode.window.showInformationMessage(`Devloom: report saved to ${target.fsPath}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    void vscode.window.showErrorMessage(`Devloom: could not write the report. ${message}`);
  }
}
