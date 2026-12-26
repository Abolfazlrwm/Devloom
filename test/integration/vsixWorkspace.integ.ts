/**
 * End-to-end integration test: runs INSIDE a real VS Code instance launched
 * from the packaged VSIX bits. The workspace under test is provided through
 * DEVLOOM_TEST_WORKSPACE (first folder) and DEVLOOM_TEST_WORKSPACE_DIRS
 * (JSON array, one entry per folder — multi-root support); a summary JSON is
 * written to DEVLOOM_TEST_OUTPUT.
 *
 * The `.integ.ts` suffix keeps this file out of the regular Vitest suite —
 * it imports `vscode`, which only exists inside the editor.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { parseJsonc } from '../../src/core/doctor/jsonc';
import type { AnalysisResult } from '../../src/core/types';
import type { DevloomApi } from '../../src/extension';

/** Canonical form for path comparison (Windows paths are case-insensitive). */
function canonicalPath(p: string): string {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

const REQUIRED_COMMANDS = [
  'devloom.analyzeWorkspace',
  'devloom.projectOverview',
  'devloom.openFinding',
  'devloom.copyFix',
  'devloom.fixPreview',
  'devloom.exportReportJson',
  'devloom.exportReportMarkdown',
  'devloom.exportReportSarif',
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
  const workspaceDirs: string[] =
    process.env.DEVLOOM_TEST_WORKSPACE_DIRS !== undefined
      ? (JSON.parse(process.env.DEVLOOM_TEST_WORKSPACE_DIRS) as string[])
      : workspaceDir !== undefined
        ? [workspaceDir]
        : [];
  const multiRoot = workspaceDirs.length > 1;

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

  // 3. The right workspace is open — every requested folder, in order.
  const opened = vscode.workspace.workspaceFolders ?? [];
  if (opened.length !== workspaceDirs.length) {
    throw new Error(`Expected ${workspaceDirs.length} workspace folder(s), got ${opened.length}`);
  }
  opened.forEach((folder, index) => {
    if (canonicalPath(folder.uri.fsPath) !== canonicalPath(workspaceDirs[index])) {
      throw new Error(
        `Workspace folder ${index} is ${folder.uri.fsPath}, expected ${workspaceDirs[index]}`,
      );
    }
  });

  // 4. Run the real analysis command and wait for the published result.
  //    Single-root: wait for the root to match. Multi-root: wait for the
  //    merged result carrying one per-folder verdict per folder.
  await vscode.commands.executeCommand('devloom.analyzeWorkspace');
  const analysis = await withTimeout(
    new Promise<AnalysisResult>((resolve) => {
      const disposable = api.analyzer.onDidChangeResult((published) => {
        if (multiRoot) {
          if (
            published.folders === undefined ||
            published.folders.length !== workspaceDirs.length
          ) {
            return;
          }
        } else if (canonicalPath(published.context.root) !== canonicalPath(workspaceDir)) {
          return;
        }
        disposable.dispose();
        resolve(published);
      });
      const cached = api.analyzer.result;
      if (cached !== undefined) {
        const cachedMatch = multiRoot
          ? cached.folders !== undefined && cached.folders.length === workspaceDirs.length
          : canonicalPath(cached.context.root) === canonicalPath(workspaceDir);
        if (cachedMatch) {
          disposable.dispose();
          resolve(cached);
        }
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

  // 4.5 Multi-root: the merged verdict is folder-attributed and every
  //     folder has its own health summary.
  if (multiRoot) {
    if (analysis.folders === undefined) {
      throw new Error('Multi-root workspace analyzed without per-folder summaries');
    }
    const annotated = analysis.findings.filter((f) => f.file !== undefined);
    if (
      annotated.length > 0 &&
      annotated.some(
        (f) =>
          f.folder === undefined || !workspaceDirs.some((dir) => path.basename(dir) === f.folder),
      )
    ) {
      throw new Error('Merged findings are missing valid folder attribution');
    }
    const summaryNames = analysis.folders.map((f) => f.name).sort();
    const expectedNames = workspaceDirs.map((dir) => path.basename(dir)).sort();
    if (JSON.stringify(summaryNames) !== JSON.stringify(expectedNames)) {
      throw new Error(
        `Folder summaries ${JSON.stringify(summaryNames)} do not match ${JSON.stringify(expectedNames)}`,
      );
    }
    console.log(
      `[devloom-integration] multi-root merged: ${analysis.folders
        .map((f) => `${f.name}=${f.health.score}/100`)
        .join(', ')}`,
    );
  }

  // 5. Workspace configuration (.devloomrc.json) is honored when present.
  //    Any folder carrying an rc file must surface in the merged summary.
  const rcFolders = workspaceDirs.filter((dir) => fs.existsSync(path.join(dir, '.devloomrc.json')));
  const hasRc = rcFolders.length > 0;
  if (hasRc && analysis.rc === undefined) {
    throw new Error('.devloomrc.json is present but the analysis reports no configuration usage');
  }
  if (hasRc) {
    const rcText = fs.readFileSync(path.join(rcFolders[0], '.devloomrc.json'), 'utf8');
    const rawRc = parseJsonc(rcText).value as {
      rules?: Record<string, string>;
      ignore?: string[];
    };
    const expectedRules = Object.keys(rawRc.rules ?? {}).length;
    if (analysis.rc?.rules !== expectedRules) {
      throw new Error(
        `Expected ${expectedRules} rc rules to be recognized, got ${analysis.rc?.rules}`,
      );
    }
    console.log(`[devloom-integration] rc applied: ${JSON.stringify(analysis.rc)}`);
  }

  // 6. Findings surface in the native Problems panel as diagnostics — and
  //    in multi-root workspaces under EVERY folder root.
  const withFiles = analysis.findings.filter((f) => f.file !== undefined && f.file !== '');
  const diagnostics = vscode.languages
    .getDiagnostics()
    .filter(([, list]) => list.some((d) => d.source === 'Devloom'));
  const diagnosticTotal = diagnostics.reduce((sum, [, list]) => sum + list.length, 0);
  if (withFiles.length > 0 && diagnosticTotal === 0) {
    throw new Error(
      `${withFiles.length} findings point at files but no Devloom diagnostics exist in the Problems panel`,
    );
  }
  if (multiRoot) {
    for (const dir of workspaceDirs) {
      // A folder only owes diagnostics when its own findings point at files.
      const folderName = path.basename(dir);
      const hasFileFindings = analysis.findings.some(
        (f) => f.folder === folderName && f.file !== undefined && f.file !== '',
      );
      if (!hasFileFindings) continue;
      const covered = diagnostics.some(([uri]) =>
        canonicalPath(uri.fsPath).startsWith(canonicalPath(dir) + path.sep),
      );
      if (!covered) {
        throw new Error(`No Devloom diagnostics resolved under folder ${dir}`);
      }
    }
  }
  const sample = diagnostics[0]?.[1].find((d) => d.source === 'Devloom');
  if (sample !== undefined && sample.code !== undefined && typeof sample.code !== 'object') {
    // Finding ids look like "env.gitignore-env"; assert the shape lightly.
    if (!String(sample.code).includes('.')) {
      throw new Error(`Diagnostic code does not look like a finding id: ${String(sample.code)}`);
    }
  }
  console.log(
    `[devloom-integration] problems panel: ${diagnostics.length} file(s), ${diagnosticTotal} diagnostic(s)`,
  );

  // 6.5 Quick fixes: code actions offer copy/preview, and the preview opens
  // a read-only devloom-fix: diff — the suggestion is never applied.
  let quickFixVerified = false;
  let diffPreviewVerified = false;
  const previewIds = new Set(
    analysis.findings.filter((f) => f.fix?.preview !== undefined).map((f) => f.id),
  );
  // Prefer a diagnostic on a real file that carries a diff preview; VS Code
  // never invokes providers for missing files, so the test must not either.
  const entries = vscode.languages.getDiagnostics().filter(([uri, list]) => {
    if (!fs.existsSync(uri.fsPath)) return false;
    return list.some((d) => d.source === 'Devloom');
  });
  const devloomEntry =
    entries.find(([, list]) => list.some((d) => previewIds.has(String(d.code)))) ?? entries[0];
  if (devloomEntry !== undefined) {
    const [uri, list] = devloomEntry;
    const diagnostic = list.find((d) => d.source === 'Devloom')!;
    console.log(
      `[devloom-integration] code actions for ${uri.fsPath} range ${JSON.stringify(diagnostic.range)}`,
    );
    // Mimic the real user flow: the file is open when a user clicks the
    // lightbulb, so open the document before asking for code actions.
    await vscode.window.showTextDocument(uri, { preview: true, preserveFocus: true });
    const actions = await withTimeout(
      Promise.resolve(
        vscode.commands.executeCommand<vscode.CodeAction[]>(
          'vscode.executeCodeActionProvider',
          uri,
          diagnostic.range,
        ),
      ),
      30_000,
      'code actions',
    );
    const devloomActions = (actions ?? []).filter((a) => a.command?.command.startsWith('devloom.'));
    quickFixVerified = devloomActions.some((a) => a.command?.command === 'devloom.copyFix');
    if (devloomActions.length === 0) {
      throw new Error(`No Devloom quick fixes were offered for ${uri.fsPath}`);
    }
    console.log(
      `[devloom-integration] quick fixes offered: ${devloomActions.map((a) => a.title).join(' | ')}`,
    );

    const previewAction = devloomActions.find((a) => a.command?.command === 'devloom.fixPreview');
    if (previewAction !== undefined && previewAction.command !== undefined) {
      await vscode.commands.executeCommand(
        previewAction.command.command,
        ...(previewAction.command.arguments ?? []),
      );
      await withTimeout(
        new Promise<void>((resolve) => {
          const check = () => {
            const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
            const input = tab?.input as
              | { scheme?: string; uri?: vscode.Uri; original?: vscode.Uri; modified?: vscode.Uri }
              | undefined;
            if (input !== undefined && typeof input === 'object' && 'modified' in input) {
              const modified = input.modified;
              if (modified?.scheme === 'devloom-fix') {
                resolve();
                return;
              }
            }
            setTimeout(check, 250);
          };
          check();
        }),
        30_000,
        'diff tab opening',
      );
      const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
      const input = tab?.input as { modified?: vscode.Uri } | undefined;
      const modifiedUri = input?.modified;
      if (modifiedUri === undefined || modifiedUri.scheme !== 'devloom-fix') {
        throw new Error('The fix preview diff did not open a devloom-fix: document');
      }
      const previewDoc = await vscode.workspace.openTextDocument(modifiedUri);
      const findingArg = previewAction.command.arguments?.[0] as
        { fix?: { preview?: { after?: string } } } | undefined;
      const expected = findingArg?.fix?.preview?.after;
      if (expected !== undefined && previewDoc.getText() !== expected) {
        throw new Error('The devloom-fix: document does not serve the suggested content');
      }
      diffPreviewVerified = true;
      console.log(
        `[devloom-integration] diff preview opened: ${modifiedUri.toString()} (${previewDoc.getText().split('\n').length} lines, read-only virtual)`,
      );
    }
  }

  // 7. Auto-refresh: touching a watched file triggers a silent re-analysis.
  const pkgPath = path.join(workspaceDir, 'package.json');
  if (fs.existsSync(pkgPath)) {
    const before = analysis.finishedAt;
    fs.writeFileSync(pkgPath, fs.readFileSync(pkgPath, 'utf8'));
    const refreshed = await withTimeout(
      new Promise<AnalysisResult>((resolve) => {
        const disposable = api.analyzer.onDidChangeResult((published) => {
          if (published.finishedAt !== before) {
            disposable.dispose();
            resolve(published);
          }
        });
      }),
      30_000,
      'auto-refresh after touching package.json',
    );
    if (refreshed.rc === undefined && hasRc) {
      throw new Error('Auto-refreshed analysis lost the .devloomrc.json usage summary');
    }
    console.log(
      `[devloom-integration] auto-refresh re-analyzed (silent) at ${refreshed.finishedAt}`,
    );
  }

  const summary = {
    workspace: path.resolve(workspaceDir),
    workspaceFolders: workspaceDirs.map((dir) => path.resolve(dir)),
    extensionVersion: extension.packageJSON?.version as string | undefined,
    filesScanned: analysis.context.files.length,
    detections: {
      languages: analysis.context.detections.languages.map((l) => l.id),
      packageManagers: analysis.context.detections.packageManagers.map((p) => p.id),
      frameworks: analysis.context.detections.frameworks.map((f) => f.id),
    },
    checksRun: analysis.checkResults.length,
    failedChecks,
    rc: analysis.rc,
    folders: analysis.folders?.map((folder) => ({
      name: folder.name,
      filesScanned: folder.filesScanned,
      findings: folder.findings,
      failedChecks: folder.failedChecks,
      health: folder.health,
    })),
    problemsPanel: { files: diagnostics.length, diagnostics: diagnosticTotal },
    quickFixVerified,
    diffPreviewVerified,
    autoRefreshVerified: fs.existsSync(pkgPath),
    findingsBySeverity: bySeverity,
    findings: analysis.findings.map((f) => ({
      severity: f.severity,
      category: f.category,
      id: f.id,
      title: f.title,
      file: f.file,
      line: f.line,
      folder: f.folder,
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
