import { describe, expect, it } from 'vitest';
import { REPORT_CSP, buildHtmlReport, escapeHtml } from '../src/core/report/html';
import { DEVLOOM_VERSION } from '../src/core/report/meta';
import type {
  AnalysisResult,
  CheckResult,
  Finding,
  FixPreview,
  ProjectContext,
  RcSummary,
} from '../src/core/types';
import { loadFixture } from './helpers/fixtures';

function findingOf(overrides: Partial<Finding> & { id: string }): Finding {
  return {
    severity: 'warning',
    category: 'tooling',
    title: overrides.id,
    ...overrides,
  };
}

function contextOf(name: string, files: string[]): ProjectContext {
  return {
    root: `/w/${name}`,
    workspaceName: name,
    files,
    truncated: false,
    config: { maxFiles: 100, excluded: ['node_modules'], maxReadChars: 1000 },
    detections: {
      languages: [],
      packageManagers: [],
      frameworks: [],
      scripts: {},
      additionalEcosystems: [],
    },
    trusted: true,
  };
}

function checkOf(id: string, findings: Finding[], error?: string): CheckResult {
  return { checkId: id, findings, durationMs: 5, ...(error === undefined ? {} : { error }) };
}

function resultOf(
  context: ProjectContext,
  findings: Finding[],
  checkResults: CheckResult[] = [],
  rc?: RcSummary,
): AnalysisResult {
  return {
    context,
    startedAt: '2026-01-01T00:00:00.000Z',
    finishedAt: '2026-01-01T00:00:01.000Z',
    findings,
    checkResults,
    ...(rc === undefined ? {} : { rc }),
  };
}

const GITIGNORE_PREVIEW: FixPreview = {
  file: '.gitignore',
  before: 'node_modules/\ndist/\n',
  after: 'node_modules/\n.env\n',
};

describe('escapeHtml', () => {
  it('escapes every HTML-significant character', () => {
    expect(escapeHtml(`<img src="x" onerror='alert(&1)'>`)).toBe(
      '&lt;img src=&quot;x&quot; onerror=&#39;alert(&amp;1)&#39;&gt;',
    );
  });
});

describe('buildHtmlReport — document shape', () => {
  const result = resultOf(contextOf('solo', ['package.json']), []);
  const html = buildHtmlReport(result);

  it('produces one complete HTML document', () => {
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('</html>');
    expect(html).toContain('<style>');
    expect(html).toContain('</style>');
  });

  it('contains no JavaScript and no external references', () => {
    expect(html).not.toContain('<script');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('http://');
    expect(html).not.toContain('https://');
    expect(html).not.toContain('src=');
    expect(html).not.toContain('href=');
  });

  it('declares a restrictive Content-Security-Policy in the head', () => {
    const head = html.slice(0, html.indexOf('</head>'));
    expect(head).toContain(`<meta http-equiv="Content-Security-Policy" content="${REPORT_CSP}">`);
    expect(REPORT_CSP).toContain("default-src 'none'");
    expect(REPORT_CSP).not.toContain('script-src');
    // The policy must precede any content it governs.
    expect(head.indexOf('Content-Security-Policy')).toBeLessThan(head.indexOf('<style>'));
  });

  it('is deterministic for the same result', () => {
    expect(buildHtmlReport(result)).toBe(html);
  });

  it('carries the version and workspace in the header and title', () => {
    expect(html).toContain(`<title>DEVLOOM Report — solo</title>`);
    expect(html).toContain(`DEVLOOM ${DEVLOOM_VERSION}`);
    expect(html).toContain('2026-01-01T00:00:01.000Z');
  });

  it('renders the health dashboard even without findings', () => {
    expect(html).toContain('Health score 100 of 100');
    expect(html).toContain('files scanned');
    expect(html).toContain('No findings — the workspace looks healthy.');
  });
});

describe('buildHtmlReport — escaping', () => {
  const hostile = resultOf(contextOf('<script>alert(1)</script>', ['a<b>.py']), [
    findingOf({
      id: 'xss.<probe>',
      title: 'Title <img src=x onerror=alert(1)>',
      detail: 'Detail with "quotes" and & ampersands',
    }),
  ]);
  const html = buildHtmlReport(hostile);

  it('never emits raw markup from dynamic values', () => {
    expect(html).not.toContain('<script>alert');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('onerror=alert(1)>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('Title &lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('Detail with &quot;quotes&quot; and &amp; ampersands');
  });
});

describe('buildHtmlReport — findings', () => {
  const findings: Finding[] = [
    findingOf({
      id: 'vcs.gitignore-missing',
      severity: 'error',
      category: 'vcs',
      title: 'No .gitignore',
      detail: 'The workspace has no .gitignore.',
      file: '.gitignore',
      line: 1,
      fix: { description: 'Create .gitignore', text: 'node_modules/\n.env\n' },
    }),
    findingOf({
      id: 'vcs.env-not-ignored',
      severity: 'warning',
      category: 'security',
      title: '.env is not ignored',
      file: '.gitignore',
      fix: {
        description: 'Append the ignore block',
        preview: GITIGNORE_PREVIEW,
      },
    }),
    findingOf({
      id: 'deps.no-lockfile',
      severity: 'info',
      category: 'dependencies',
      title: 'No lockfile',
      folder: 'packages/app',
      file: 'package.json',
      line: 3,
    }),
  ];
  const html = buildHtmlReport(resultOf(contextOf('demo', ['package.json']), findings));

  it('numbers and badges every finding with its check and category', () => {
    expect(html).toContain('<span class="fnum">#1</span>');
    expect(html).toContain('<span class="fnum">#3</span>');
    expect(html).toContain('>ERROR</span>');
    expect(html).toContain('>WARNING</span>');
    expect(html).toContain('>INFO</span>');
    expect(html).toContain('<code>vcs.gitignore-missing</code>');
    expect(html).toContain('<code>deps.no-lockfile</code>');
    expect(html).toContain('category</span> dependencies');
  });

  it('renders folder-attributed locations as folder/file:line', () => {
    expect(html).toContain('<code>packages/app/package.json:3</code>');
    expect(html).toContain('<code>.gitignore:1</code>');
  });

  it('renders copyable fix text in a code block', () => {
    expect(html).toContain('Suggested fix:</strong> Create .gitignore');
    expect(html).toContain('<pre class="fixtext">node_modules/\n.env\n</pre>');
  });

  it('renders the fix preview as a colored unified diff', () => {
    expect(html).toContain('Copy-only preview of <code>.gitignore</code>');
    expect(html).toContain('class="d-del"');
    expect(html).toContain('class="d-add"');
    expect(html).toContain('+++ b/.gitignore');
    // The added line appears escaped inside an added span.
    expect(html).toContain(`<span class="d-add">+.env</span>`);
  });

  it('counts severities in the dashboard bars', () => {
    expect(html).toContain('<span class="sev-count">1</span>');
    expect(html).toContain('findings</span>');
  });
});

describe('buildHtmlReport — multi-root and configuration', () => {
  const folderVerdict = {
    name: 'packages/app',
    root: '/w/demo/packages/app',
    trusted: true,
    filesScanned: 12,
    truncated: false,
    findings: 3,
    failedChecks: 1,
    health: { score: 71, grade: 'C', label: 'Needs attention' },
  };
  const multiRoot: AnalysisResult = {
    ...resultOf(
      contextOf('demo', ['package.json']),
      [findingOf({ id: 'deps.no-lockfile' })],
      [checkOf('deps', [], 'crashed hard'), checkOf('vcs', [])],
      { rules: 2, ignore: 1, overridden: 1, suppressed: 3 },
    ),
    folders: [folderVerdict],
  };
  const html = buildHtmlReport(multiRoot);

  it('renders one card per folder with score, files and findings', () => {
    expect(html).toContain('<h2>Folders</h2>');
    expect(html).toContain('packages/app');
    expect(html).toContain('71/100 (C — Needs attention)');
    expect(html).toContain('files scanned</span><b>12</b>');
    expect(html).toContain('findings</span><b>3</b>');
    expect(html).toContain('failed checks</span><b>1</b>');
  });

  it('reports the applied .devloomrc.json configuration', () => {
    expect(html).toContain('<h2>Configuration</h2>');
    expect(html).toContain('2 rules, 1 ignore pattern, 1 re-severitied, 3 suppressed');
  });

  it('marks failed checks in the checks table', () => {
    expect(html).toContain('<td class="fail">error: crashed hard</td>');
    expect(html).toContain('<td class="ok">ok</td>');
  });
});

describe('buildHtmlReport — fixture analysis (django-basic)', () => {
  it('renders a real analysis without leaking .env values', async () => {
    const { analyzeWorkspace } = await import('../src/core/analyzer/analyze');
    const result = await analyzeWorkspace({
      root: '/workspace/django-basic',
      workspaceName: 'django-basic',
      trusted: true,
      fs: loadFixture('django-basic'),
    });
    const html = buildHtmlReport(result);

    expect(html).toContain('<title>DEVLOOM Report — django-basic</title>');
    expect(html).toContain('<code>django.debug-true</code>');
    expect(html).toContain('<h2>Detections</h2>');
    expect(html).toContain('Django');
    // Secret values from the fixture .env must never leak into the report.
    expect(html).not.toContain('fixture-placeholder');
    expect(html).not.toContain('fixture:fixture');
  }, 30000);
});
