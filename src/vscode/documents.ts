import * as vscode from 'vscode';
import type { AnalysisResult, Finding } from '../core/types';
import { buildOverviewMarkdown } from '../core/report/overview';

const SCHEME = 'devloom-report';
const OVERVIEW_PATH = '/overview.md';
const EXPLANATION_PATH = '/ai-explanation.md';
const MAX_STORED_EXPLANATIONS = 10;

/** Virtual URI whose content is the project overview of the last analysis. */
export function overviewUri(): vscode.Uri {
  return vscode.Uri.from({ scheme: SCHEME, path: OVERVIEW_PATH });
}

interface ExplanationEntry {
  title: string;
  content: string;
}

/**
 * Serves generated DEVLOOM markdown documents through a virtual scheme so
 * they render inside the built-in Markdown preview — no webviews required.
 *
 * - `devloom-report:overview.md` — live project overview of the last run.
 * - `devloom-report:ai-explanation.md?{nonce}` — one stored AI explanation.
 */
export class DevloomDocuments implements vscode.TextDocumentContentProvider, vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.emitter.event;

  private readonly explanations = new Map<string, ExplanationEntry>();

  constructor(private readonly getOverview: () => AnalysisResult | undefined) {}

  /** Notifies open previews that the overview content changed. */
  refreshOverview(): void {
    this.emitter.fire(overviewUri());
  }

  /** Stores an AI explanation and returns the virtual URI that serves it. */
  createExplanationUri(finding: Finding, content: string): vscode.Uri {
    const nonce = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    this.explanations.set(nonce, { title: finding.title, content });
    while (this.explanations.size > MAX_STORED_EXPLANATIONS) {
      const oldest = this.explanations.keys().next().value;
      if (oldest === undefined) break;
      this.explanations.delete(oldest);
    }
    return vscode.Uri.from({ scheme: SCHEME, path: EXPLANATION_PATH, query: nonce });
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    if (uri.path === EXPLANATION_PATH) {
      const entry = this.explanations.get(uri.query);
      if (entry === undefined) {
        return [
          '# Devloom AI',
          '',
          'This explanation is no longer stored. Run **Devloom: Explain Finding with AI** again.',
          '',
        ].join('\n');
      }
      return [
        `# Devloom AI — ${entry.title}`,
        '',
        entry.content,
        '',
        '---',
        '',
        '_Only finding metadata was sent to your endpoint. File contents and environment values never leave this workspace._',
        '',
      ].join('\n');
    }

    const result = this.getOverview();
    if (result === undefined) {
      return [
        '# DEVLOOM — Workspace Doctor',
        '',
        'No analysis yet. Run **Devloom: Analyze Workspace** first.',
        '',
      ].join('\n');
    }
    return buildOverviewMarkdown(result);
  }

  dispose(): void {
    this.emitter.dispose();
  }
}

/** Opens a virtual DEVLOOM document in the Markdown preview side panel. */
export async function openMarkdownPreview(uri: vscode.Uri): Promise<void> {
  try {
    await vscode.commands.executeCommand('markdown.showPreviewToSide', uri);
  } catch {
    await vscode.window.showWarningMessage(
      'Devloom: could not open the Markdown preview. Open the document manually.',
    );
  }
}
