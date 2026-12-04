import * as vscode from 'vscode';
import type { Finding } from '../core/types';
import type { DevloomDiagnostics } from './diagnostics';

/**
 * Quick-fix code actions for DEVLOOM diagnostics.
 *
 * Every Devloom diagnostic that carries a fix offers:
 * - **Copy fix** — puts the copyable command/snippet on the clipboard;
 * - **Preview fix diff** — opens the native diff editor with the suggestion
 *   on the right (read-only virtual document), never applied.
 *
 * Both actions stay within the extension's read-only contract: they either
 * copy text or show a diff. Nothing edits a file.
 */
export class DevloomCodeActions implements vscode.CodeActionProvider {
  static readonly providedKinds = [vscode.CodeActionKind.QuickFix];

  static readonly SELECTOR: vscode.DocumentSelector = { scheme: 'file' };

  constructor(private readonly diagnostics: DevloomDiagnostics) {}

  provideCodeActions(
    document: vscode.TextDocument,
    _range: vscode.Range | vscode.Selection,
    context: vscode.CodeActionContext,
  ): vscode.CodeAction[] {
    const actions: vscode.CodeAction[] = [];
    for (const diagnostic of context.diagnostics) {
      const finding = this.diagnostics.findingFor(document.uri, diagnostic);
      if (finding === undefined || finding.fix === undefined) continue;
      actions.push(...this.actionsFor(finding));
    }
    return actions;
  }

  /** Action mapping for one finding (kept small and linear on purpose). */
  private actionsFor(finding: Finding): vscode.CodeAction[] {
    const actions: vscode.CodeAction[] = [];
    if (finding.fix?.text !== undefined) {
      const copy = new vscode.CodeAction(
        `Copy fix: ${finding.fix.description}`,
        vscode.CodeActionKind.QuickFix,
      );
      copy.command = {
        title: 'Copy fix to the clipboard',
        command: 'devloom.copyFix',
        arguments: [finding],
      };
      actions.push(copy);
    }
    if (finding.fix?.preview !== undefined) {
      const preview = new vscode.CodeAction(
        `Preview fix diff: ${finding.fix.preview.file}`,
        vscode.CodeActionKind.QuickFix,
      );
      preview.command = {
        title: 'Preview the fix as a diff (copy-only)',
        command: 'devloom.fixPreview',
        arguments: [finding],
      };
      actions.push(preview);
    }
    return actions;
  }
}
