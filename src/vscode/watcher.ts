import * as vscode from 'vscode';
import { RefreshScheduler } from '../core/refreshScheduler';
import type { AnalyzerService } from './analyzerService';

/**
 * Keeps the doctor's verdict fresh: after the first analysis, DEVLOOM
 * watches the manifest and config files that actually influence the
 * checks (package manifests, lockfiles, tsconfig, compose files, env
 * markers, .gitignore, .devloomrc.json, ...) and quietly re-analyzes the
 * workspace when they change.
 *
 * Deliberately conservative:
 * - only fires after the user has run an analysis at least once,
 * - debounces bursts (saves, checkouts, installs) for two seconds,
 * - never stacks on a running analysis — a change made meanwhile is
 *   retried once that analysis finishes, so the verdict never goes stale,
 * - skips churn inside dependency and build directories,
 * - silent mode: window progress instead of a notification, no toast.
 * Toggleable through `devloom.analyze.autoRefresh`.
 */

/** Files whose change can alter the doctor's verdict. */
const WATCH_GLOB =
  '**/{package.json,package-lock.json,pnpm-lock.yaml,yarn.lock,npm-shrinkwrap.json,bun.lockb,' +
  'requirements.txt,requirements-dev.txt,dev-requirements.txt,Pipfile,Pipfile.lock,poetry.lock,' +
  'pyproject.toml,setup.py,tsconfig.json,tsconfig.*.json,jsconfig.json,' +
  'docker-compose.yml,docker-compose.yaml,compose.yml,compose.yaml,Dockerfile,' +
  '.devloomrc.json,.gitignore,manage.py,settings.py,.env,.env.*,*.env}';

/** Directories whose churn should not wake the doctor. */
const NOISY_SEGMENTS = new Set([
  'node_modules',
  '.git',
  'venv',
  '.venv',
  'dist',
  'build',
  'out',
  'coverage',
  '__pycache__',
  '.tox',
  '.mypy_cache',
  '.pytest_cache',
  '.cache',
  'target',
  '.vscode-test',
]);

const DEBOUNCE_MS = 2000;

export class AutoRefreshWatcher implements vscode.Disposable {
  private readonly watcher: vscode.FileSystemWatcher;
  private readonly listeners: vscode.Disposable[] = [];
  private readonly scheduler: RefreshScheduler;

  constructor(private readonly analyzer: AnalyzerService) {
    this.scheduler = new RefreshScheduler({
      delayMs: DEBOUNCE_MS,
      isBusy: () => this.analyzer.isRunning,
      run: () => this.refresh(),
    });
    this.watcher = vscode.workspace.createFileSystemWatcher(WATCH_GLOB);
    for (const event of [
      this.watcher.onDidChange,
      this.watcher.onDidCreate,
      this.watcher.onDidDelete,
    ]) {
      this.listeners.push(event((uri) => this.onTouched(uri)));
    }
  }

  private onTouched(uri: vscode.Uri): void {
    if (!this.isRelevant(uri)) return;
    this.scheduler.request();
  }

  /** Cheap pre-filter: skip churn inside dependency and build trees. */
  private isRelevant(uri: vscode.Uri): boolean {
    for (const segment of uri.path.split('/')) {
      if (NOISY_SEGMENTS.has(segment)) return false;
    }
    return true;
  }

  private async refresh(): Promise<void> {
    const enabled = vscode.workspace
      .getConfiguration('devloom')
      .get<boolean>('analyze.autoRefresh', true);
    if (!enabled) return;
    // Only refresh once the user has actually asked for a verdict. A busy
    // analyzer is handled by the scheduler, which retries instead.
    if (this.analyzer.result === undefined) return;
    const folders = vscode.workspace.workspaceFolders ?? [];
    if (folders.length === 0) return;
    await this.analyzer.analyze(folders, vscode.workspace.isTrusted, { silent: true });
  }

  dispose(): void {
    this.scheduler.dispose();
    for (const listener of this.listeners) listener.dispose();
    this.watcher.dispose();
  }
}
