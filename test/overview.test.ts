import { describe, expect, it } from 'vitest';
import { analyzeWorkspace } from '../src/core/analyzer/analyze';
import { DEVLOOM_VERSION } from '../src/core/report/meta';
import { buildOverviewMarkdown, healthVerdict } from '../src/core/report/overview';
import type { Finding } from '../src/core/types';
import { loadFixture } from './helpers/fixtures';

async function analyzeFixture(name: string, root: string) {
  return analyzeWorkspace({ root, workspaceName: name, trusted: true, fs: loadFixture(name) });
}

describe('health verdict', () => {
  it('reports a healthy workspace', () => {
    expect(healthVerdict([])).toBe('All checks passed — this workspace looks healthy.');
  });

  it('summarizes counts and demands fixes when errors exist', () => {
    const findings = [
      { severity: 'error' },
      { severity: 'error' },
      { severity: 'warning' },
    ] as Finding[];
    expect(healthVerdict(findings)).toBe('2 errors, 1 warning — fixes needed.');
  });

  it('treats warnings-only workspaces as worth a look', () => {
    const findings = [{ severity: 'warning' }, { severity: 'info' }] as Finding[];
    expect(healthVerdict(findings)).toBe('1 warning, 1 info — worth a look.');
  });
});

describe('project overview markdown', () => {
  it('renders stack, verdict and top findings for django-basic', async () => {
    const result = await analyzeFixture('django-basic', '/workspace/django-basic');
    const text = buildOverviewMarkdown(result);

    expect(text).toContain('# DEVLOOM — Workspace Doctor');
    expect(text).toContain('**Workspace:** django-basic');
    expect(text).toContain('## Stack');
    expect(text).toContain('| Languages |');
    expect(text).toContain('Python (analyzed)');
    expect(text).toContain('pip — requirements.txt');
    expect(text).toContain('Django');
    expect(text).toContain('## Findings');
    expect(text).toContain('| **Total** | **');
    expect(text).toContain('### Highest-priority findings');
    expect(text).toContain('**[ERROR]');
    expect(text).toContain('· fix available');
    expect(text).toContain('## Next steps');
    expect(text).toContain(`v${DEVLOOM_VERSION}`);
    expect(text).toContain('no workspace files were modified');
  });

  it('sorts top findings by severity', async () => {
    const result = await analyzeFixture('django-basic', '/workspace/django-basic');
    const text = buildOverviewMarkdown(result);
    const firstError = text.indexOf('**[ERROR]');
    const firstWarning = text.indexOf('**[WARNING]');
    expect(firstError).toBeGreaterThan(-1);
    expect(firstWarning).toBeGreaterThan(firstError);
  });

  it('renders a healthy workspace without a findings list', async () => {
    const result = await analyzeWorkspace({
      root: '/w/plain',
      workspaceName: 'plain',
      trusted: true,
      fs: loadFixture('plain'),
    });
    const text = buildOverviewMarkdown(result);
    expect(text).toContain('> All checks passed — this workspace looks healthy.');
    expect(text).toContain('| **Total** | **0** |');
    expect(text).not.toContain('### Highest-priority findings');
  });

  it('mentions untrusted workspaces and truncated scans', async () => {
    const result = await analyzeWorkspace({
      root: '/w/django-untrusted',
      workspaceName: 'django-untrusted',
      trusted: false,
      fs: loadFixture('django-basic'),
      config: { maxFiles: 2 },
    });
    const text = buildOverviewMarkdown(result);
    expect(text).toContain('untrusted — limited analysis');
    expect(text).toContain('scan truncated');
  });

  it('never leaks environment values from fixtures', async () => {
    const result = await analyzeFixture('django-basic', '/workspace/django-basic');
    const text = buildOverviewMarkdown(result);
    expect(text).not.toContain('fixture-placeholder');
    expect(text).not.toContain('fixture:fixture');
  });
});
