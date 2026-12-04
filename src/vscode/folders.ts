import * as vscode from 'vscode';
import type { Finding } from '../core/types';

/**
 * Resolves the workspace folder a finding belongs to.
 *
 * Multi-root merged results annotate every finding with the folder name it
 * came from; single-folder findings have no annotation and resolve to the
 * first (only) workspace folder, which preserves the pre-multi-root
 * behavior exactly.
 */
export function folderForFinding(
  finding: Finding,
  folders: readonly vscode.WorkspaceFolder[] = vscode.workspace.workspaceFolders ?? [],
): vscode.WorkspaceFolder | undefined {
  if (finding.folder !== undefined) {
    const named = folders.find((folder) => folder.name === finding.folder);
    if (named !== undefined) return named;
  }
  return folders[0];
}
