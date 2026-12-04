import * as vscode from 'vscode';
import type { AnalyzerService } from './analyzerService';
import { buildHtmlReport } from '../core/report/html';
import { buildJsonReport } from '../core/report/json';
import { buildMarkdownReport } from '../core/report/markdown';
import { buildSarifReportForResults } from '../core/report/sarif';

/** Supported report export formats. */
export type ExportFormat = 'json' | 'markdown' | 'sarif' | 'html';

const EXPORT_META: Record<ExportFormat, { extension: string; filterLabel: string }> = {
  json: { extension: 'json', filterLabel: 'DEVLOOM report (JSON)' },
  markdown: { extension: 'md', filterLabel: 'DEVLOOM report (Markdown)' },
  sarif: { extension: 'sarif', filterLabel: 'DEVLOOM report (SARIF 2.1.0)' },
  html: { extension: 'html', filterLabel: 'DEVLOOM report (HTML)' },
};

/**
 * Exports the latest analysis result as a JSON, Markdown, SARIF or
 * self-contained HTML file. The user picks the destination through the
 * native save dialog.
 */
export async function exportReport(analyzer: AnalyzerService, format: ExportFormat): Promise<void> {
  const result = analyzer.result;
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (result === undefined || folder === undefined) {
    void vscode.window.showWarningMessage('Devloom: run an analysis before exporting a report.');
    return;
  }

  const meta = EXPORT_META[format];
  let content: string;
  let unplaced = 0;
  if (format === 'json') {
    content = buildJsonReport(result);
  } else if (format === 'sarif') {
    // One SARIF run per workspace folder: every folder keeps its own root
    // and relative paths, which is exactly how SARIF models a multi-root
    // workspace. A single-folder run produces one run — identical output
    // to before.
    const perFolder = analyzer.folders.map((part) => part.result);
    const built = buildSarifReportForResults(perFolder.length > 0 ? perFolder : [result]);
    content = built.sarif;
    unplaced = built.unplaced;
  } else if (format === 'html') {
    content = buildHtmlReport(result);
  } else {
    content = buildMarkdownReport(result);
  }
  const target = await vscode.window.showSaveDialog({
    defaultUri: vscode.Uri.joinPath(folder.uri, `devloom-report.${meta.extension}`),
    filters: { [meta.filterLabel]: [meta.extension] },
  });
  if (target === undefined) return;

  try {
    await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(content));
    const note =
      unplaced > 0
        ? ` ${unplaced} workspace-level finding${unplaced === 1 ? '' : 's'} without a file path ${unplaced === 1 ? 'is' : 'are'} not included in SARIF.`
        : '';
    void vscode.window.showInformationMessage(`Devloom: report saved to ${target.fsPath}.${note}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    void vscode.window.showErrorMessage(`Devloom: could not write the report. ${message}`);
  }
}
