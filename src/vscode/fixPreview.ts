import * as vscode from 'vscode';
import type { Finding } from '../core/types';

/**
 * Copy-only fix previews in the native diff editor.
 *
 * `devloom-fix:` is a virtual, read-only scheme serving the "after" content
 * of a finding's fix preview. The `devloom.fixPreview` command stages the
 * suggested content here and opens `vscode.diff` between the real file (or
 * an empty virtual document when the file is missing) and this virtual
 * "after" document.
 *
 * SECURITY / SAFETY INVARIANT: nothing in this flow can write to the
 * workspace. The virtual document is read-only, the diff editor never syncs
 * it back, and DEVLOOM holds no write path at all.
 */

const SCHEME = 'devloom-fix';
const MAX_STAGED_PREVIEWS = 20;

export class FixPreviewProvider implements vscode.TextDocumentContentProvider, vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.emitter.event;

  private readonly staged = new Map<string, string>();

  /**
   * Stores the suggested content and returns the virtual URI that serves
   * it. The file name stays in the URI path so the diff editor derives the
   * language from the extension.
   */
  stage(file: string, content: string, nonce: string): vscode.Uri {
    const uri = vscode.Uri.from({ scheme: SCHEME, path: `/${file}`, query: nonce });
    this.staged.set(uri.toString(), content);
    while (this.staged.size > MAX_STAGED_PREVIEWS) {
      const oldest = this.staged.keys().next().value;
      if (oldest === undefined) break;
      this.staged.delete(oldest);
    }
    return uri;
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.staged.get(uri.toString()) ?? '';
  }

  dispose(): void {
    this.emitter.dispose();
  }
}

/**
 * Opens the native diff view for a finding's fix preview: the current file
 * on the left, the never-applied suggestion on the right. Falls back to an
 * empty virtual document when the file does not exist yet.
 */
export async function openFixDiff(
  folder: vscode.WorkspaceFolder,
  finding: Finding,
  provider: FixPreviewProvider,
): Promise<void> {
  const preview = finding.fix?.preview;
  if (preview === undefined) {
    void vscode.window.showWarningMessage('Devloom: this finding has no diff preview.');
    return;
  }

  const nonce = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const right = provider.stage(preview.file, preview.after, nonce);

  const target = vscode.Uri.joinPath(folder.uri, preview.file);
  let exists = true;
  try {
    await vscode.workspace.fs.stat(target);
  } catch {
    exists = false;
  }

  // Show the file as it is right now when possible — the diff then answers
  // "what would change *today*". When the file is missing (the common case
  // for created files), the left side is an empty virtual document.
  const left = exists ? target : provider.stage(preview.file, '', `${nonce}-empty`);

  const name = preview.file.split('/').pop() ?? preview.file;
  const title = `${name} — Devloom fix preview (copy-only, never applied)`;
  await vscode.commands.executeCommand('vscode.diff', left, right, title, { preview: true });

  // Best effort syntax highlighting for the suggestion side; ignore editors
  // that do not know the language id.
  try {
    const document = await vscode.workspace.openTextDocument(right);
    if (preview.language !== undefined) {
      await vscode.languages.setTextDocumentLanguage(document, preview.language);
    }
  } catch {
    // Language id unknown in this editor — plain text is fine.
  }
}
