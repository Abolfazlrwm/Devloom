/**
 * End-to-end integration test: runs INSIDE a real VS Code instance launched
 * from the packaged VSIX bits. The workspace under test is provided through
 * DEVLOOM_TEST_WORKSPACE; a summary JSON is written to DEVLOOM_TEST_OUTPUT.
 *
 * The `.integ.ts` suffix keeps this file out of the regular Vitest suite —
 * it imports `vscode`, which only exists inside the editor.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { AnalysisResult } from '../../src/core/types';
import type { DevloomApi } from '../../src/extension';

const REQUIRED_COMMANDS = [
  'devloom.analyzeWorkspace',
  'devloom.projectOverview',
  'devloom.openFinding',
  'devloom.copyFix',
  'devloom.exportReportJson',
  'devloom.exportReportMarkdown',
];

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    }),
  ]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

async function main(): Promise<void> {
  const started = Date.now();
  const workspaceDir = process.env.DEVLOOM_TEST_WORKSPACE;
  const outputPath = process.env.DEVLOOM_TEST_OUTPUT;

  if (workspaceDir === undefined || !fs.existsSync(workspaceDir)) {
    throw new Error(`DEVLOOM_TEST_WORKSPACE must point at an existing folder: ${workspaceDir}`);
  }

  // 1. The packaged extension must activate on its own.
  const extension = vscode.extensions.getExtension<DevloomApi>('Abolfazlrwm.devloom');
  if (extension === undefined) {
    throw new Error('DEVLOOM is not loaded — check the extension development path');
  }
  const api = await withTimeout(Promise.resolve(extension.activate()), 30_000, 'activation');
  void api;

  // 2. Every advertised command is registered.
  const commands = await vscode.commands.getCommands(true);
  const devloomCommands = commands.filter((c) => c.startsWith('devloom.'));
  const missing = REQUIRED_COMMANDS.filter((c) => !devloomCommands.includes(c));
  if (missing.length > 0) {
    throw new Error(`Missing commands: ${missing.join(', ')}`);
  }

  // 3. The right workspace is open.
  if (
    vscode.workspace.workspaceFolders === undefined ||
    vscode.workspace.workspaceFolders.length === 0
  ) {
    throw new Error('No workspace folder was opened');
  }
  const root = vscode.workspace.workspaceFolders[0].uri.fsPath;
  if (path.resolve(root) !== path.resolve(workspaceDir)) {
    throw new Error(`Opened workspace ${root} does not match ${workspaceDir}`);
  }

  // 4. Run the real analysis command and wait for the published result.
  await vscode.commands.executeCommand('devloom.analyzeWorkspace');
  const analysis = await withTimeout(
    new Promise<AnalysisResult>((resolve) => {
      const disposable = api.analyzer.onDidChangeResult((published) => {
        if (path.resolve(published.context.root) !== path.resolve(workspaceDir)) return;
        disposable.dispose();
        resolve(published);
      });
      const cached = api.analyzer.result;
      if (
        cached !== undefined &&
        path.resolve(cached.context.root) === path.resolve(workspaceDir)
      ) {
        disposable.dispose();
        resolve(cached);
      }
    }),
    120_000,
    'analysis',
  );

  const failedChecks = analysis.checkResults.filter((r) => r.error !== undefined);
  const bySeverity: Record<string, number> = {};
  for (const finding of analysis.findings) {
    bySeverity[finding.severity] = (bySeverity[finding.severity] ?? 0) + 1;
  }

  const summary = {
    workspace: path.resolve(workspaceDir),
    extensionVersion: extension.packageJSON?.version as string | undefined,
    filesScanned: analysis.context.files.length,
    detections: {
      languages: analysis.context.detections.languages.map((l) => l.id),
      packageManagers: analysis.context.detections.packageManagers.map((p) => p.id),
      frameworks: analysis.context.detections.frameworks.map((f) => f.id),
    },
    checksRun: analysis.checkResults.length,
    failedChecks,
    findingsBySeverity: bySeverity,
    findings: analysis.findings.map((f) => ({
      severity: f.severity,
      category: f.category,
      id: f.id,
      title: f.title,
      file: f.file,
      line: f.line,
    })),
    durationMs: Date.now() - started,
  };

  console.log(`[devloom-integration] ${JSON.stringify(summary, null, 2)}`);

  if (outputPath !== undefined) {
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, JSON.stringify(summary, null, 2));
  }

  if (failedChecks.length > 0) {
    throw new Error(`Checks failed inside VS Code: ${JSON.stringify(failedChecks)}`);
  }
  if (analysis.checkResults.length < 20) {
    throw new Error(`Only ${analysis.checkResults.length} checks ran — expected the full registry`);
  }
  if (analysis.context.files.length === 0) {
    throw new Error('The workspace walk found no files');
  }
}

/**
 * Entry point required by @vscode/test-electron: the compiled module must
 * export a `run` function.
 */
export async function run(): Promise<void> {
  try {
    await main();
  } catch (error: unknown) {
    console.error('[devloom-integration] FAILED:', error);
    throw error;
  }
}
