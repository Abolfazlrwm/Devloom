import * as vscode from 'vscode';
import type { AnalysisResult, Finding, Severity } from '../core/types';

/**
 * Surfaces DEVLOOM findings in the native Problems panel.
 *
 * Every finding that points at a file becomes a `vscode.Diagnostic` with
 * the finding id as its code and `Devloom` as its source, so users can
 * work through the doctor's verdict with the editor tooling they already
 * know (filtering, next/previous problem, file badges). Toggleable through
 * `devloom.problems.enabled`; clearing is instant.
 */

const SEVERITY_MAP: Record<Severity, vscode.DiagnosticSeverity> = {
  error: vscode.DiagnosticSeverity.Error,
  warning: vscode.DiagnosticSeverity.Warning,
  info: vscode.DiagnosticSeverity.Information,
  hint: vscode.DiagnosticSeverity.Hint,
};

/** Pure mapping exposed for tests: finding -> diagnostic pieces. */
export function describeFinding(finding: Finding): {
  line: number;
  severity: vscode.DiagnosticSeverity;
  message: string;
  code: string;
} {
  const zeroBased = Math.max(0, (finding.line ?? 1) - 1);
  return {
    line: zeroBased,
    severity: SEVERITY_MAP[finding.severity],
    message: finding.title,
    code: finding.id,
  };
}

export class DevloomDiagnostics implements vscode.Disposable {
  private readonly collection: vscode.DiagnosticCollection;
  private readonly configListener: vscode.Disposable;
  /** Findings behind the diagnostics of the latest render (for quick fixes). */
  private readonly byDiagnostic = new Map<vscode.Diagnostic, Finding>();
  private folder: vscode.WorkspaceFolder | undefined;
  private result: AnalysisResult | undefined;

  constructor() {
    this.collection = vscode.languages.createDiagnosticCollection('devloom');
    this.configListener = vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('devloom.problems.enabled')) this.render();
    });
  }

  /** Returns the finding a rendered diagnostic was built from. */
  findingFor(diagnostic: vscode.Diagnostic): Finding | undefined {
    return this.byDiagnostic.get(diagnostic);
  }

  /** Called with the latest analysis result (or undefined to clear). */
  update(folder: vscode.WorkspaceFolder | undefined, result: AnalysisResult | undefined): void {
    this.folder = folder;
    this.result = result;
    this.render();
  }

  private render(): void {
    this.byDiagnostic.clear();
    if (this.result === undefined || this.folder === undefined) {
      this.collection.clear();
      return;
    }
    const enabled = vscode.workspace
      .getConfiguration('devloom')
      .get<boolean>('problems.enabled', true);
    if (!enabled) {
      this.collection.clear();
      return;
    }

    const byFile = new Map<string, vscode.Diagnostic[]>();
    for (const finding of this.result.findings) {
      if (finding.file === undefined || finding.file === '') continue;
      const described = describeFinding(finding);
      const diagnostic = new vscode.Diagnostic(
        new vscode.Range(described.line, 0, described.line, 0),
        described.message,
        described.severity,
      );
      diagnostic.source = 'Devloom';
      diagnostic.code = described.code;
      if (finding.fix !== undefined) {
        this.byDiagnostic.set(diagnostic, finding);
      }
      const list = byFile.get(finding.file);
      if (list === undefined) byFile.set(finding.file, [diagnostic]);
      else list.push(diagnostic);
    }

    const entries: Array<[vscode.Uri, vscode.Diagnostic[]]> = [];
    for (const [file, diagnostics] of byFile) {
      entries.push([vscode.Uri.joinPath(this.folder.uri, file), diagnostics]);
    }
    this.collection.set(entries);
  }

  dispose(): void {
    this.collection.dispose();
    this.configListener.dispose();
  }
}
