import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyzeWorkspace } from '../src/core/analyzer/analyze';
import { buildJsonReport } from '../src/core/report/json';
import { buildMarkdownReport } from '../src/core/report/markdown';
import { DEVLOOM_VERSION } from '../src/core/report/meta';
import { loadFixture } from './helpers/fixtures';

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
