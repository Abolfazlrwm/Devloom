import { linkSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { main, parseArgs } from '../src/cli/cli';
import {
  compareWithBaseline,
  fingerprintFinding,
  parseBaseline,
  type Baseline,
} from '../src/core/report/baseline';
import type { Finding } from '../src/core/types';

function finding(overrides: Partial<Finding> = {}): Finding {
  return {
    id: 'env.gitignore-env',
    severity: 'error',
    category: 'security',
    title: '.env is not ignored by git',
    file: '.gitignore',
    line: 3,
    ...overrides,
  };
}

function report(findings: unknown[]): string {
  return JSON.stringify({ generator: 'devloom', version: '0.0.0', findings });
}

function baselineOf(findings: unknown[]): Baseline {
  const parsed = parseBaseline(report(findings));
  if ('error' in parsed) throw new Error(parsed.error);
  return parsed.baseline;
}

describe('fingerprintFinding', () => {
  it('ignores line numbers and free text other than the title', () => {
    const a = finding({ line: 3, detail: 'one' });
    const b = finding({ line: 40, detail: 'two', severity: 'warning' });
    expect(fingerprintFinding(a)).toBe(fingerprintFinding(b));
  });

  it('distinguishes check, file, folder and title', () => {
    const base = fingerprintFinding(finding());
    expect(fingerprintFinding(finding({ id: 'other' }))).not.toBe(base);
    expect(fingerprintFinding(finding({ file: 'api/.gitignore' }))).not.toBe(base);
    expect(fingerprintFinding(finding({ folder: 'api' }))).not.toBe(base);
    expect(fingerprintFinding(finding({ title: 'x' }))).not.toBe(base);
  });

  it('cannot be forged by joining fields differently', () => {
    const a = fingerprintFinding({ id: 'a', file: 'b|c', title: 't' });
    const b = fingerprintFinding({ id: 'a|b', file: 'c', title: 't' });
    expect(a).not.toBe(b);
  });
});

describe('parseBaseline', () => {
  it('reads JSON saved with a UTF-8 byte order mark', () => {
    const parsed = parseBaseline(`\uFEFF${report([finding()])}`);
    expect('baseline' in parsed && parsed.baseline.total).toBe(1);
  });

  it('accepts a DEVLOOM JSON report', () => {
    const parsed = parseBaseline(report([finding(), finding()]));
    expect('baseline' in parsed && parsed.baseline.total).toBe(2);
  });

  it.each([
    ['not json', 'not valid JSON'],
    ['[]', 'not a DEVLOOM JSON report'],
    ['null', 'not a DEVLOOM JSON report'],
    [JSON.stringify({ findings: [] }), 'not a DEVLOOM JSON report'],
    [JSON.stringify({ version: '2.1.0', runs: [] }), 'not a DEVLOOM JSON report'],
    [report([{ title: 'no id' }]), 'finding #1 is missing its id or title'],
    [report([{ id: 'x', title: 't', file: 42 }]), 'finding #1 is missing its id or title'],
  ])('rejects %s', (text, message) => {
    const parsed = parseBaseline(text);
    expect('error' in parsed && parsed.error).toContain(message);
  });
});

describe('compareWithBaseline', () => {
  it('splits new from known and counts resolved entries', () => {
    const known = finding();
    const fresh = finding({ id: 'deps.lockfile-missing', title: 'No lockfile', file: undefined });
    const fixed = finding({ id: 'django.debug-true', title: 'DEBUG on', file: 'settings.py' });
    const result = compareWithBaseline([known, fresh], baselineOf([known, fixed]));
    expect(result.newFindings).toEqual([fresh]);
    expect(result.known).toBe(1);
    expect(result.resolved).toBe(1);
  });

  it('matches duplicates one-for-one (multiset semantics)', () => {
    const repeated = finding();
    const result = compareWithBaseline([repeated, repeated], baselineOf([repeated]));
    expect(result.newFindings).toHaveLength(1);
    expect(result.newIndexes).toEqual([1]);
    expect(result.known).toBe(1);
    expect(result.resolved).toBe(0);
  });

  it('treats a moved line as the same finding', () => {
    const result = compareWithBaseline([finding({ line: 99 })], baselineOf([finding({ line: 3 })]));
    expect(result.newFindings).toEqual([]);
  });
});

describe('CLI --baseline', () => {
  const dir = mkdtempSync(join(tmpdir(), 'devloom-baseline-'));
  let stderr: string;

  beforeEach(() => {
    stderr = '';
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      stderr += String(chunk);
      return true;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('parses --baseline and -b', () => {
    expect(parseArgs(['--baseline', 'b.json']).options?.baseline).toBe('b.json');
    expect(parseArgs(['-b', 'b.json']).options?.baseline).toBe('b.json');
    expect(parseArgs(['--baseline']).error).toContain('--baseline needs');
    expect(parseArgs(['--baseline', '--fail-on']).error).toContain('--baseline needs');
  });

  it('rejects a missing output value before a short option', () => {
    expect(parseArgs(['-o', '-b', 'saved.json']).error).toContain('--output');
    expect(parseArgs(['--output', '-f', 'json']).error).toContain('--output');
  });

  it('protects the input report even when the output is a second name for it', async () => {
    const input = join(dir, 'saved.json');
    const alias = join(dir, 'alias.json');
    const before = report([finding()]);
    writeFileSync(input, before);
    linkSync(input, alias);
    for (const output of [input, alias]) {
      const code = await main(['analyze', 'test/fixtures/plain', '-b', input, '-o', output]);
      expect(code).toBe(2);
      expect(stderr).toContain('different files');
      expect(readFileSync(input, 'utf8')).toBe(before);
    }
  });

  it('writes machine-readable counts and new indexes without dropping known rows', async () => {
    const path = 'test/fixtures/django-basic';
    const input = join(dir, 'earlier.json');
    const output = join(dir, 'later.json');
    const args = ['analyze', path, '-f', 'json', '--fail-on', 'none'];
    expect(await main([...args, '-o', output])).toBe(0);
    const original = JSON.parse(readFileSync(output, 'utf8')) as {
      summary: object;
      findings: Finding[];
    };
    expect(original.summary).not.toHaveProperty('baseline');
    expect(original.findings.length).toBeGreaterThan(1);
    const earlier = report([original.findings[0], finding({ id: 'retired.rule' })]);
    writeFileSync(input, earlier);
    expect(await main([...args, '-b', input, '-o', output])).toBe(0);
    const compared = JSON.parse(readFileSync(output, 'utf8')) as typeof original;
    expect(compared.findings).toEqual(original.findings);
    expect(compared.summary).toMatchObject({
      baseline: {
        new: original.findings.length - 1,
        known: 1,
        resolved: 1,
        newIndexes: original.findings.slice(1).map((_, index) => index + 1),
      },
    });
    expect(readFileSync(input, 'utf8')).toBe(earlier);
    expect(parseBaseline(readFileSync(output, 'utf8'))).toHaveProperty('baseline');
  });

  it('passes when every finding is already in the baseline', async () => {
    const baselinePath = join(dir, 'self.json');
    const first = await main([
      'analyze',
      'test/fixtures/django-basic',
      '--format',
      'json',
      '-o',
      baselinePath,
      '--fail-on',
      'none',
    ]);
    expect(first).toBe(0);
    const recorded = JSON.parse(readFileSync(baselinePath, 'utf8')) as { findings: unknown[] };
    expect(recorded.findings.length).toBeGreaterThan(0);

    const code = await main([
      'analyze',
      'test/fixtures/django-basic',
      '--baseline',
      baselinePath,
      '--fail-on',
      'hint',
    ]);
    expect(code).toBe(0);
    expect(stderr).toContain(`baseline: 0 new, ${recorded.findings.length} known, 0 resolved`);
  }, 30000);

  it('fails on findings missing from the baseline and lists them', async () => {
    const baselinePath = join(dir, 'empty.json');
    writeFileSync(baselinePath, report([]));
    const code = await main(['analyze', 'test/fixtures/django-basic', '-b', baselinePath]);
    expect(code).toBe(1);
    expect(stderr).toMatch(/baseline: \d+ new, 0 known, 0 resolved/);
    expect(stderr).toContain('  new error: ');
  }, 30000);

  it('exits 2 for an unreadable or invalid baseline instead of ignoring it', async () => {
    const missing = await main(['analyze', 'test/fixtures/plain', '-b', join(dir, 'nope.json')]);
    expect(missing).toBe(2);
    expect(stderr).toContain('cannot read baseline');

    const sarifPath = join(dir, 'wrong.sarif');
    writeFileSync(sarifPath, JSON.stringify({ version: '2.1.0', runs: [] }));
    const invalid = await main(['analyze', 'test/fixtures/plain', '-b', sarifPath]);
    expect(invalid).toBe(2);
    expect(stderr).toContain('not a DEVLOOM JSON report');
  });
});
