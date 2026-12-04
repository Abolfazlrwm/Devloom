import * as vscode from 'vscode';
import type { Finding, Severity } from '../core/types';
import type { FolderAnalysis } from './analyzerService';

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

/**
 * Stable key for a rendered diagnostic. VS Code may hand providers *copies*
 * of diagnostic objects, so quick-fix lookups must match by value, not by
 * object identity.
 */
function diagnosticKey(uri: vscode.Uri, diagnostic: vscode.Diagnostic): string {
  return [
    uri.toString(),
    diagnostic.range.start.line,
    diagnostic.range.start.character,
    diagnostic.message,
    String(diagnostic.code),
  ].join('|');
}

export class DevloomDiagnostics implements vscode.Disposable {
  private readonly collection: vscode.DiagnosticCollection;
  private readonly configListener: vscode.Disposable;
  /** Findings behind the diagnostics of the latest render (for quick fixes). */
  private readonly byDiagnostic = new Map<string, Finding>();
  private parts: readonly FolderAnalysis[] = [];

  constructor() {
    this.collection = vscode.languages.createDiagnosticCollection('devloom');
    this.configListener = vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('devloom.problems.enabled')) this.render();
    });
  }

  /** Returns the finding a rendered diagnostic was built from. */
  findingFor(uri: vscode.Uri, diagnostic: vscode.Diagnostic): Finding | undefined {
    return this.byDiagnostic.get(diagnosticKey(uri, diagnostic));
  }

  /**
   * Called with the per-folder results of the latest run (empty to clear).
   * Rendering happens per folder so every `file` path resolves against its
   * own root — the core of correct multi-root diagnostics.
   */
  update(parts: readonly FolderAnalysis[]): void {
    this.parts = parts;
    this.render();
  }

  private render(): void {
    this.byDiagnostic.clear();
    if (this.parts.length === 0) {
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

    const entries: Array<[vscode.Uri, vscode.Diagnostic[]]> = [];
    for (const part of this.parts) {
      const byFile = new Map<string, vscode.Diagnostic[]>();
      for (const finding of part.result.findings) {
        if (finding.file === undefined || finding.file === '') continue;
        const described = describeFinding(finding);
        const diagnostic = new vscode.Diagnostic(
          new vscode.Range(described.line, 0, described.line, 0),
          described.message,
          described.severity,
        );
        diagnostic.source = 'Devloom';
        diagnostic.code = described.code;
        const list = byFile.get(finding.file);
        if (list === undefined) byFile.set(finding.file, [diagnostic]);
        else list.push(diagnostic);
        if (finding.fix !== undefined) {
          const uri = vscode.Uri.joinPath(part.folder.uri, finding.file);
          this.byDiagnostic.set(diagnosticKey(uri, diagnostic), finding);
        }
      }
      for (const [file, diagnostics] of byFile) {
        entries.push([vscode.Uri.joinPath(part.folder.uri, file), diagnostics]);
      }
    }
    this.collection.set(entries);
  }

  dispose(): void {
    this.collection.dispose();
    this.configListener.dispose();
  }
}
