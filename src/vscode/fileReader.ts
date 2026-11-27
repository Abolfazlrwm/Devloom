import * as vscode from 'vscode';
import type { FileReader } from '../core/types';

/**
 * `FileReader` implementation backed by `vscode.workspace.fs`.
 *
 * All core modules see workspace-relative paths with forward slashes; this
 * class translates them to real URIs against the workspace root, which keeps
 * the core portable across Windows and Linux.
 */
export class VsCodeFileReader implements FileReader {
  private readonly decoder = new TextDecoder('utf-8', { fatal: false });

  constructor(private readonly root: vscode.Uri) {}

  private uri(relativePath: string): vscode.Uri {
    const clean = relativePath.replace(/^\/+/, '').replace(/\/+$/, '');
    return clean === '' ? this.root : vscode.Uri.joinPath(this.root, clean);
  }

  async exists(path: string): Promise<boolean> {
    try {
      await vscode.workspace.fs.stat(this.uri(path));
      return true;
    } catch {
      return false;
    }
  }

  async read(path: string): Promise<string | undefined> {
    try {
      const bytes = await vscode.workspace.fs.readFile(this.uri(path));
      return this.decoder.decode(bytes);
    } catch {
      return undefined;
    }
  }

  async list(path: string): Promise<string[]> {
    const entries = await vscode.workspace.fs.readDirectory(this.uri(path));
    return entries.map(([name]) => name);
  }
}
