import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyzeWorkspace } from '../src/core/analyzer/analyze';
import { mergeAnalysisResults } from '../src/core/analyzer/merge';
import { buildJsonReport } from '../src/core/report/json';
import { buildMarkdownReport } from '../src/core/report/markdown';
import { buildOverviewMarkdown } from '../src/core/report/overview';
import { DEVLOOM_VERSION } from '../src/core/report/meta';
import { loadFixture } from './helpers/fixtures';
import { FakeFs } from './helpers/fakeFs';

async function analyzeFixture(name: string, root: string) {
  return analyzeWorkspace({ root, workspaceName: name, trusted: true, fs: loadFixture(name) });
}

describe('JSON report', () => {
  it('matches the package version constant', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
    expect(DEVLOOM_VERSION).toBe(pkg.version);
  });

  it('renders a complete, value-free report for django-basic', async () => {
    const result = await analyzeFixture('django-basic', '/workspace/django-basic');
    const text = buildJsonReport(result);
    const report = JSON.parse(text) as {
      generator: string;
      version: string;
      workspace: { name: string; filesScanned: number; truncated: boolean };
      summary: { total: number; bySeverity: Record<string, number> };
      findings: Array<{ id: string; file?: string; fix?: { text?: string } }>;
      checks: Array<{ id: string; findings: number }>;
    };

    expect(report.generator).toBe('devloom');
    expect(report.version).toBe(DEVLOOM_VERSION);
    expect(report.workspace.name).toBe('django-basic');
    expect(report.workspace.filesScanned).toBeGreaterThan(5);
    expect(report.summary.total).toBe(result.findings.length);
    expect(report.summary.bySeverity.error).toBe(3);
    expect(report.findings).toHaveLength(result.findings.length);
    expect(report.findings.map((f) => f.id)).toContain('django.debug-true');
    expect(report.checks).toHaveLength(result.checkResults.length);

    // Secret values from the fixture .env must never leak into the report.
    expect(text).not.toContain('fixture-placeholder');
    expect(text).not.toContain('fixture:fixture');
    // File paths must use forward slashes (Windows-activation fix text may
    // legitimately contain backslashes).
    for (const finding of report.findings) {
      if (finding.file !== undefined) {
        expect(finding.file).not.toContain('\\');
      }
    }
  });
});

describe('Markdown report', () => {
  it('renders findings, locations and fixes for django-basic', async () => {
    const result = await analyzeFixture('django-basic', '/workspace/django-basic');
    const text = buildMarkdownReport(result);

    expect(text).toContain('# DEVLOOM Workspace Doctor Report');
    expect(text).toContain('**Workspace:** django-basic');
    expect(text).toContain(`**DEVLOOM version:** ${DEVLOOM_VERSION}`);
    expect(text).toContain('## Summary');
    expect(text).toContain('## Findings');
    expect(text).toContain('[ERROR] Django DEBUG mode is enabled');
    expect(text).toContain('`mysite/settings.py:12`');
    expect(text).toContain('DEBUG = False');
    expect(text).toContain('SECRET_KEY = os.environ["SECRET_KEY"]');
    expect(text).toContain('python manage.py makemigrations app');
    expect(text).toContain('## Checks');
    expect(text).not.toContain('fixture-placeholder');
    expect(text).not.toContain('fixture:fixture');
  });

  it('renders a healthy workspace without findings', async () => {
    const result = await analyzeWorkspace({
      root: '/w/plain',
      workspaceName: 'plain',
      trusted: true,
      fs: loadFixture('plain'),
    });
    const text = buildMarkdownReport(result);
    expect(text).toContain('No findings — the workspace looks healthy.');
  });
});

describe('copy-only fix previews in reports', () => {
  async function analyzeNoGitignore() {
    const fs = new FakeFs()
      .addFile('package.json', JSON.stringify({ name: 'demo', private: true }))
      .addFile('src/index.js', 'const x = 1;\n');
    return analyzeWorkspace({ root: '/w/demo', workspaceName: 'demo', trusted: true, fs });
  }

  it('passes the fix preview through the JSON report untouched', async () => {
    const result = await analyzeNoGitignore();
    const finding = result.findings.find((f) => f.id === 'vcs.gitignore-missing');
    expect(finding?.fix?.preview).toMatchObject({ file: '.gitignore', before: '' });

    const report = JSON.parse(buildJsonReport(result)) as {
      findings: Array<{ id: string; fix?: { preview?: { file: string; before: string } } }>;
    };
    const reported = report.findings.find((f) => f.id === 'vcs.gitignore-missing');
    expect(reported?.fix?.preview).toEqual(finding?.fix?.preview);
  });

  it('renders a copy-only diff block in the Markdown report', async () => {
    const result = await analyzeNoGitignore();
    const text = buildMarkdownReport(result);

    expect(text).toContain('```diff');
    expect(text).toContain('--- a/.gitignore');
    expect(text).toContain('+++ b/.gitignore');
    expect(text).toContain('+node_modules/');
    expect(text).toContain('Copy-only preview of `.gitignore`');
  });
});

describe('multi-root merged reports', () => {
  async function mergedFixture() {
    const node = await analyzeFixture('node-basic', '/workspace/node-basic');
    const django = await analyzeFixture('django-basic', '/workspace/django-basic');
    return mergeAnalysisResults([node, django], 'monorepo');
  }

  it('JSON: workspace carries folder summaries, findings carry their folder', async () => {
    const merged = await mergedFixture();
    const report = JSON.parse(buildJsonReport(merged)) as {
      workspace: {
        name: string;
        filesScanned: number;
        folders?: Array<{ name: string; filesScanned: number; health: { score: number } }>;
      };
      findings: Array<{ id: string; folder?: string; file?: string }>;
      checks: Array<{ id: string; folder?: string }>;
      summary: { total: number };
    };

    expect(report.workspace.name).toBe('monorepo');
    expect(report.workspace.folders?.map((f) => f.name)).toEqual(['node-basic', 'django-basic']);
    expect(report.workspace.filesScanned).toBe(merged.context.files.length);
    expect(report.findings).toHaveLength(merged.findings.length);
    for (const finding of report.findings) expect(finding.folder).toBeDefined();
    expect(report.checks.every((check) => check.folder !== undefined)).toBe(true);
    expect(report.summary.total).toBe(merged.findings.length);
  });

  it('Markdown: folder bullets and folder-prefixed locations', async () => {
    const text = buildMarkdownReport(await mergedFixture());
    expect(text).toContain('**Workspace:** monorepo — 2 folders');
    expect(text).toContain('- **django-basic** — ');
    expect(text).toContain('`django-basic/mysite/settings.py:12`');
    expect(text).toContain('`django.debug-true` — django-basic');
    // Secret values never leak, even merged.
    expect(text).not.toContain('fixture-placeholder');
  });

  it('overview: honest multi-root header and per-folder verdicts', async () => {
    const text = buildOverviewMarkdown(await mergedFixture());
    expect(text).toContain('**Workspace:** monorepo — 2 folders');
    expect(text).toContain('- **django-basic** — ');
    expect(text).toContain('- **node-basic** — ');
    expect(text).not.toContain('(/workspace/');
  });
});
