import * as vscode from 'vscode';
import type { AnalysisResult } from '../core/types';

export type DevloomNode =
  | {
      kind: 'section';
      label: string;
      icon: vscode.ThemeIcon;
      expanded: boolean;
      children: DevloomNode[];
    }
  | {
      kind: 'leaf';
      label: string;
      description?: string;
      tooltip?: string;
      icon: vscode.ThemeIcon;
      command?: string;
    };

function leaf(label: string, icon: string, options: Partial<Extract<DevloomNode, { kind: 'leaf' }>> = {}): DevloomNode {
  return { kind: 'leaf', label, icon: new vscode.ThemeIcon(icon), ...options };
}

/**
 * Native TreeView provider for the DEVLOOM sidebar. Uses TreeItems only —
 * no webviews — so the panel stays fast, accessible and theme-aware.
 */
export class DevloomTree implements vscode.TreeDataProvider<DevloomNode> {
  private readonly emitter = new vscode.EventEmitter<DevloomNode | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;

  private result: AnalysisResult | undefined;

  setResult(result: AnalysisResult | undefined): void {
    this.result = result;
    this.emitter.fire(undefined);
  }

  getTreeItem(node: DevloomNode): vscode.TreeItem {
    if (node.kind === 'section') {
      const item = new vscode.TreeItem(
        node.label,
        node.expanded
          ? vscode.TreeItemCollapsibleState.Expanded
          : vscode.TreeItemCollapsibleState.Collapsed,
      );
      item.iconPath = node.icon;
      item.contextValue = 'devloom-section';
      return item;
    }
    const item = new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.None);
    if (node.description !== undefined) item.description = node.description;
    if (node.tooltip !== undefined) item.tooltip = node.tooltip;
    item.iconPath = node.icon;
    if (node.command !== undefined) {
      item.command = { title: node.label, command: node.command };
    }
    return item;
  }

  getChildren(node?: DevloomNode): DevloomNode[] {
    if (node === undefined) return this.rootNodes();
    if (node.kind === 'section') return node.children;
    return [];
  }

  private rootNodes(): DevloomNode[] {
    if (this.result === undefined) {
      return [
        leaf('Run Devloom: Analyze Workspace', 'zap', {
          description: 'no analysis yet',
          tooltip: 'Start a read-only analysis of this workspace.',
          command: 'devloom.analyzeWorkspace',
        }),
      ];
    }

    const { context, findings } = this.result;
    return [
      { kind: 'section', label: 'Workspace Overview', icon: new vscode.ThemeIcon('root-folder'), expanded: true, children: this.overviewChildren() },
      { kind: 'section', label: 'Findings', icon: new vscode.ThemeIcon('pulse'), expanded: true, children: this.findingsChildren(findings.length) },
      { kind: 'section', label: 'Scan Details', icon: new vscode.ThemeIcon('info'), expanded: false, children: this.scanChildren(context.files.length, context.truncated) },
    ];
  }

  private overviewChildren(): DevloomNode[] {
    const { detections } = this.result!.context;
    const nodes: DevloomNode[] = [];

    for (const language of detections.languages) {
      nodes.push(
        leaf(language.name, 'code', {
          description: language.supported ? 'analyzed' : 'detected only',
          tooltip: `Evidence: ${language.evidence.join(', ')}`,
        }),
      );
    }

    for (const pm of detections.packageManagers) {
      nodes.push(
        leaf(pm.name, 'package', {
          description: pm.lockfile ?? 'no lockfile',
          tooltip: `Evidence: ${pm.evidence.join(', ')}`,
        }),
      );
    }

    for (const framework of detections.frameworks) {
      nodes.push(
        leaf(framework.name, 'extensions', {
          tooltip: `Evidence: ${framework.evidence.join(', ')}`,
        }),
      );
    }

    for (const [name, script] of Object.entries(detections.scripts)) {
      nodes.push(leaf(name, 'terminal', { description: script }));
    }

    if (nodes.length === 0) {
      nodes.push(leaf('Nothing detected', 'circle-slash', {
        tooltip: 'No supported languages, package managers or frameworks were found.',
      }));
    }
    return nodes;
  }

  private findingsChildren(count: number): DevloomNode[] {
    if (count === 0) {
      return [
        leaf('No findings yet', 'check-all', {
          description: 'doctor engine arrives in 0.1.0',
        }),
      ];
    }
    return [leaf(`${count} findings`, 'pulse', { description: 'details arrive with the doctor engine' })];
  }

  private scanChildren(fileCount: number, truncated: boolean): DevloomNode[] {
    return [
      leaf('Files scanned', 'files', {
        description: truncated ? `${fileCount}+ (scan truncated)` : `${fileCount}`,
        tooltip: truncated
          ? 'The scan stopped at the configured file limit. Raise devloom.analysis.maxFiles to scan deeper.'
          : 'All files in the workspace were collected (excluded directories skipped).',
      }),
    ];
  }
}
