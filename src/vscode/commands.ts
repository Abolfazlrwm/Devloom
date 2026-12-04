import * as vscode from 'vscode';
import { COMMAND_SPECS, type CommandId } from '../core/commands';
import type { Finding } from '../core/types';
import type { AiService } from './aiService';
import type { AnalyzerService } from './analyzerService';
import type { DevloomDocuments } from './documents';
import { openMarkdownPreview, overviewUri } from './documents';
import type { FixPreviewProvider } from './fixPreview';
import { openFixDiff } from './fixPreview';
import { folderForFinding } from './folders';
import { exportReport } from './reportExport';
import type { DevloomTree } from './tree';

export interface DevloomServices {
  analyzer: AnalyzerService;
  tree: DevloomTree;
  ai: AiService;
  documents: DevloomDocuments;
  fixPreviews: FixPreviewProvider;
}

type HandlerFactory = (
  context: vscode.ExtensionContext,
  services: DevloomServices,
) => (...args: unknown[]) => unknown;

function asFinding(arg: unknown): Finding | undefined {
  if (typeof arg !== 'object' || arg === null) return undefined;
  const candidate = arg as Partial<Finding>;
  return typeof candidate.id === 'string' && typeof candidate.title === 'string'
    ? (candidate as Finding)
    : undefined;
}

/**
 * Handlers for every command declared in `COMMAND_SPECS`. The `Record`
 * key type makes adding a spec without a handler a compile-time error.
 */
const handlers: Record<CommandId, HandlerFactory> = {
  'devloom.projectOverview': (_context, services) => async () => {
    const folders = vscode.workspace.workspaceFolders ?? [];
    if (services.analyzer.result === undefined) {
      if (folders.length === 0) {
        void vscode.window.showWarningMessage('Devloom: open a folder to analyze it first.');
        return;
      }
      // First visit: run the doctor, then show the rendered overview.
      await services.analyzer.analyze(folders, vscode.workspace.isTrusted);
    }
    if (services.analyzer.result === undefined) return;
    await openMarkdownPreview(overviewUri());
  },
  'devloom.analyzeWorkspace': (_context, services) => () =>
    services.analyzer.analyze(vscode.workspace.workspaceFolders ?? [], vscode.workspace.isTrusted),
  'devloom.openFinding': () => (arg) => {
    const finding = asFinding(arg);
    if (finding === undefined) {
      void vscode.window.showWarningMessage('Devloom: no finding was selected.');
      return;
    }
    if (finding.file === undefined) {
      void vscode.window.showInformationMessage(
        `Devloom: ${finding.title}${finding.detail !== undefined ? ` — ${finding.detail}` : ''}`,
      );
      return;
    }
    const folder = folderForFinding(finding);
    if (folder === undefined) {
      void vscode.window.showWarningMessage('Devloom: open the workspace folder first.');
      return;
    }
    const uri = vscode.Uri.joinPath(folder.uri, finding.file);
    const options: vscode.TextDocumentShowOptions = {};
    if (finding.line !== undefined) {
      const position = new vscode.Position(Math.max(0, finding.line - 1), 0);
      options.selection = new vscode.Range(position, position);
    }
    void vscode.window
      .showTextDocument(uri, options)
      .then(undefined, () =>
        vscode.window.showWarningMessage(`Devloom: could not open ${finding.file}.`),
      );
  },
  'devloom.copyFix': () => (arg) => {
    const finding = asFinding(arg);
    const text = finding?.fix?.text;
    if (finding === undefined || text === undefined) {
      void vscode.window.showWarningMessage('Devloom: this finding has no copyable fix.');
      return;
    }
    void vscode.env.clipboard.writeText(text).then(
      () => vscode.window.showInformationMessage('Devloom: fix copied to clipboard.'),
      () => vscode.window.showErrorMessage('Devloom: could not copy to clipboard.'),
    );
  },
  'devloom.fixPreview': (_context, services) => async (arg) => {
    const finding = asFinding(arg);
    if (finding === undefined || finding.fix?.preview === undefined) {
      void vscode.window.showWarningMessage(
        'Devloom: run the doctor first, then pick a finding with a diff preview.',
      );
      return;
    }
    const folder = folderForFinding(finding);
    if (folder === undefined) {
      void vscode.window.showWarningMessage('Devloom: open the workspace folder first.');
      return;
    }
    await openFixDiff(folder, finding, services.fixPreviews);
  },
  'devloom.exportReportJson': (_context, services) => () => exportReport(services.analyzer, 'json'),
  'devloom.exportReportMarkdown': (_context, services) => () =>
    exportReport(services.analyzer, 'markdown'),
  'devloom.exportReportSarif': (_context, services) => () =>
    exportReport(services.analyzer, 'sarif'),
  'devloom.exportReportHtml': (_context, services) => () => exportReport(services.analyzer, 'html'),
  'devloom.aiConfigure': (_context, services) => () => configureApiKey(services),
  'devloom.aiExplainFinding': (_context, services) => async (arg) => {
    const finding = asFinding(arg);
    const context = services.analyzer.result?.context;
    if (finding === undefined || context === undefined) {
      void vscode.window.showWarningMessage(
        'Devloom AI: select a finding after running an analysis.',
      );
      return;
    }
    const explanation = await services.ai.explainFinding(finding, context);
    if (explanation === undefined) return;
    const uri = services.documents.createExplanationUri(finding, explanation);
    await openMarkdownPreview(uri);
  },
};

async function configureApiKey(services: DevloomServices): Promise<void> {
  const key = await vscode.window.showInputBox({
    title: 'Devloom AI: OpenAI API key',
    prompt:
      'Stored in VS Code SecretStorage on this machine. Leave empty to remove the stored key.',
    password: true,
    ignoreFocusOut: true,
  });
  if (key === undefined) return;
  if (key.trim() === '') {
    await services.ai.deleteApiKey();
    void vscode.window.showInformationMessage('Devloom AI: stored API key removed.');
    return;
  }
  await services.ai.setApiKey(key.trim());
  void vscode.window.showInformationMessage(
    'Devloom AI: API key stored. Enable devloom.ai.enabled to use the assistant.',
  );
}

/** Registers every DEVLOOM command with VS Code. */
export function registerCommands(
  context: vscode.ExtensionContext,
  services: DevloomServices,
): void {
  for (const spec of COMMAND_SPECS) {
    const handler = handlers[spec.id](context, services);
    context.subscriptions.push(vscode.commands.registerCommand(spec.id, handler));
  }
}
