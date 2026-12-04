import * as vscode from 'vscode';
import type { AnalysisResult, Finding, Severity } from '../core/types';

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
    }
  | { kind: 'finding'; finding: Finding };

const SEVERITY_ICONS: Record<Severity, string> = {
  error: 'error',
  warning: 'warning',
  info: 'info',
  hint: 'lightbulb',
};

function leaf(
  label: string,
  icon: string,
  options: Partial<Extract<DevloomNode, { kind: 'leaf' }>> = {},
): DevloomNode {
  return { kind: 'leaf', label, icon: new vscode.ThemeIcon(icon), ...options };
}

/** Escapes inline Markdown characters so titles never break the tooltip. */
function escapeInline(text: string): string {
  return text.replace(/([\\`*_\[\]])/g, '\\$1');
}

/** Fenced code block that stays valid even if the fix contains backticks. */
function fenced(text: string): string {
  const marker = text.includes('```') ? '~~~' : '```';
  return `${marker}\n${text}\n${marker}`;
}

/**
 * Rich Markdown tooltip for a finding: severity header with theme icon,
 * check id, location, detail and the copyable fix as a fenced code block.
 */
function findingTooltip(finding: Finding): vscode.MarkdownString {
  const markdown = new vscode.MarkdownString();
  markdown.supportThemeIcons = true;
  markdown.appendMarkdown(
    `### $(${SEVERITY_ICONS[finding.severity]}) ${escapeInline(finding.title)}\n\n`,
  );
  markdown.appendMarkdown(`Check: \`${finding.id}\``);
  if (finding.file !== undefined) {
    const location =
      (finding.folder !== undefined ? `${finding.folder}/` : '') +
      finding.file +
      (finding.line !== undefined ? `:${finding.line}` : '');
    markdown.appendMarkdown(` · Location: \`${location}\``);
  }
  if (finding.detail !== undefined) {
    markdown.appendMarkdown(`\n\n${escapeInline(finding.detail)}`);
  }
  if (finding.fix !== undefined) {
    markdown.appendMarkdown(`\n\n**Fix — ${escapeInline(finding.fix.description)}**`);
    if (finding.fix.text !== undefined) {
      markdown.appendMarkdown(`\n\n${fenced(finding.fix.text)}`);
    }
    if (finding.fix.preview !== undefined) {
      markdown.appendMarkdown(
        `\n\n\_A copy-only diff preview of \`${escapeInline(finding.fix.preview.file)}\` is available from the row actions — DEVLOOM never applies it._`,
      );
    }
  }
  markdown.appendMarkdown(
    '\n\n_Use the row actions to copy the fix, preview the diff, or ask Devloom AI._',
  );
  return markdown;
}

const SEVERITY_GROUPS: Array<{ severity: Severity; label: string; expanded: boolean }> = [
  { severity: 'error', label: 'Errors', expanded: true },
  { severity: 'warning', label: 'Warnings', expanded: true },
  { severity: 'info', label: 'Info', expanded: false },
  { severity: 'hint', label: 'Hints', expanded: false },
];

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

    if (node.kind === 'finding') {
      const finding = node.finding;
      const item = new vscode.TreeItem(finding.title, vscode.TreeItemCollapsibleState.None);
      item.description =
        finding.file !== undefined
          ? `${finding.folder !== undefined ? `${finding.folder}/` : ''}${finding.file}${
              finding.line !== undefined ? `:${finding.line}` : ''
            }`
          : (finding.folder ?? finding.severity);
      item.iconPath = new vscode.ThemeIcon(SEVERITY_ICONS[finding.severity]);
      item.tooltip = findingTooltip(finding);
      item.contextValue =
        finding.fix?.preview !== undefined
          ? 'devloom-finding-haspreview'
          : finding.fix?.text !== undefined
            ? 'devloom-finding-hasfix'
            : 'devloom-finding';
      if (finding.file !== undefined) {
        item.command = {
          title: 'Devloom: Open Finding',
          command: 'devloom.openFinding',
          arguments: [finding],
        };
      }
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
    // Before the first analysis the tree stays empty so the contributed
    // viewsWelcome (run button + privacy note) takes over the panel.
    if (this.result === undefined) return [];

    const { context, findings } = this.result;
    const folders = this.result.folders;
    return [
      {
        kind: 'section',
        label: 'Workspace Overview',
        icon: new vscode.ThemeIcon('root-folder'),
        expanded: true,
        children: this.overviewChildren(),
      },
      {
        kind: 'section',
        label: `Findings (${findings.length})`,
        icon: new vscode.ThemeIcon('pulse'),
        expanded: true,
        children: this.findingsChildren(findings),
      },
      ...(folders !== undefined && folders.length > 0
        ? [
            {
              kind: 'section' as const,
              label: `Folders (${folders.length})`,
              icon: new vscode.ThemeIcon('folder-active'),
              expanded: true,
              children: folders.map((folder) =>
                leaf(folder.name, 'folder-active', {
                  description: `${folder.filesScanned} files · ${folder.health.score}/100 (${folder.health.grade})`,
                  tooltip: `${folder.root}\n\n${folder.findings} finding(s), ${folder.failedChecks} failed check(s) — ${folder.health.label}`,
                }),
              ),
            },
          ]
        : []),
      {
        kind: 'section',
        label: 'Scan Details',
        icon: new vscode.ThemeIcon('info'),
        expanded: false,
        children: this.scanChildren(context.files.length, context.truncated, context.trusted),
      },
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
      nodes.push(
        leaf('Nothing detected', 'circle-slash', {
          tooltip: 'No supported languages, package managers or frameworks were found.',
        }),
      );
    }
    return nodes;
  }

  private findingsChildren(findings: Finding[]): DevloomNode[] {
    if (findings.length === 0) {
      return [
        leaf('Workspace looks healthy', 'check-all', {
          tooltip: 'No problems were found by the doctor checks.',
        }),
      ];
    }
    return SEVERITY_GROUPS.flatMap((group) => {
      const groupFindings = findings.filter((f) => f.severity === group.severity);
      if (groupFindings.length === 0) return [];
      return [
        {
          kind: 'section' as const,
          label: `${group.label} (${groupFindings.length})`,
          icon: new vscode.ThemeIcon(SEVERITY_ICONS[group.severity]),
          expanded: group.expanded,
          children: groupFindings.map((finding) => ({ kind: 'finding' as const, finding })),
        },
      ];
    });
  }

  private scanChildren(fileCount: number, truncated: boolean, trusted: boolean): DevloomNode[] {
    return [
      leaf('Files scanned', 'files', {
        description: truncated ? `${fileCount}+ (scan truncated)` : `${fileCount}`,
        tooltip: truncated
          ? 'The scan stopped at the configured file limit. Raise devloom.analysis.maxFiles to scan deeper.'
          : 'All files in the workspace were collected (excluded directories skipped).',
      }),
      leaf('Workspace trust', 'shield', {
        description: trusted ? 'trusted' : 'untrusted (limited analysis)',
        tooltip: trusted
          ? 'Full read-only analysis is active.'
          : 'In untrusted workspaces DEVLOOM skips checks that inspect environment file contents.',
      }),
    ];
  }
}
