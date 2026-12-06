import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeExitCode, main, parseArgs, type CliOptions } from '../src/cli/cli';
import type { Finding } from '../src/core/types';

function finding(severity: Finding['severity']): Finding {
  return { id: `x.${severity}`, severity, category: 'tooling', title: 't' };
}

describe('parseArgs', () => {
  it('uses sensible defaults', () => {
    const { options, error } = parseArgs([]);
    expect(error).toBeUndefined();
    expect(options).toMatchObject({
      command: 'analyze',
      path: '.',
      format: 'markdown',
      failOn: 'error',
    });
  });

  it('accepts the analyze verb and a positional path', () => {
    const { options } = parseArgs(['analyze', 'some/project']);
    expect(options?.command).toBe('analyze');
    expect(options?.path).toBe('some/project');
  });

  it('parses all options with short aliases', () => {
    const { options } = parseArgs([
      'analyze',
      '.',
      '-f',
      'sarif',
      '-o',
      'out.sarif',
      '--fail-on',
      'warning',
      '--max-files',
      '123',
      '--max-read-chars',
      '456',
    ]);
    expect(options).toMatchObject({
      format: 'sarif',
      output: 'out.sarif',
      failOn: 'warning',
      maxFiles: 123,
      maxReadChars: 456,
    } satisfies Partial<CliOptions>);
  });

  it('maps help and version flags', () => {
    expect(parseArgs(['help'])?.options?.command).toBe('help');
    expect(parseArgs(['--help'])?.options?.command).toBe('help');
    expect(parseArgs(['-h'])?.options?.command).toBe('help');
    expect(parseArgs(['--version'])?.options?.command).toBe('version');
    expect(parseArgs(['-v'])?.options?.command).toBe('version');
  });

  it('rejects invalid values and unknown options', () => {
    expect(parseArgs(['--format', 'xml'])?.error).toContain('--format');
    expect(parseArgs(['--fail-on', 'fatal'])?.error).toContain('--fail-on');
    expect(parseArgs(['--output'])?.error).toContain('--output');
    expect(parseArgs(['--bogus'])?.error).toContain('unknown option');
    expect(parseArgs(['a', 'b'])?.error).toContain('extra path');
    expect(parseArgs(['--max-files', '0'])?.error).toContain('--max-files');
    expect(parseArgs(['--max-files', 'abc'])?.error).toContain('--max-files');
  });
});

describe('computeExitCode', () => {
  it('fails when findings exist at or above the threshold', () => {
    const findings = [finding('warning'), finding('hint')];
    expect(computeExitCode(findings, 'error')).toBe(0);
    expect(computeExitCode(findings, 'warning')).toBe(1);
    expect(computeExitCode(findings, 'info')).toBe(1);
    expect(computeExitCode(findings, 'hint')).toBe(1);
    expect(computeExitCode(findings, 'none')).toBe(0);
  });

  it('passes on an empty verdict', () => {
    expect(computeExitCode([], 'error')).toBe(0);
  });
});

describe('main', () => {
  let stdout: string;
  let stderr: string;

  beforeEach(() => {
    stdout = '';
    stderr = '';
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      stdout += String(chunk);
      return true;
    });
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      stderr += String(chunk);
      return true;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('prints usage and exits 0 for help', async () => {
    const code = await main(['--help']);
    expect(code).toBe(0);
    expect(stdout).toContain('DEVLOOM — Workspace Doctor (headless)');
    expect(stdout).toContain('--format');
  });

  it('prints the version and exits 0', async () => {
    const code = await main(['--version']);
    expect(code).toBe(0);
    expect(stdout).toMatch(/^devloom \d+\.\d+\.\d+\n$/);
  });

  it('exits 2 with an explanation for invalid input', async () => {
    const code = await main(['--format', 'xml']);
    expect(code).toBe(2);
    expect(stderr).toContain('devloom: --format must be one of');
  });

  it('exits 2 for a nonexistent folder', async () => {
    const code = await main(['analyze', '/definitely/not/here']);
    expect(code).toBe(2);
    expect(stderr).toContain('no such folder');
  });

  it('exits 2 when the path is a file, not a folder (regression: silent clean pass)', async () => {
    const code = await main(['analyze', 'package.json', '--fail-on', 'hint']);
    expect(code).toBe(2);
    expect(stderr).toContain('not a folder');
    expect(stdout).toBe('');
  });

  it('exits 2, not 1, when the report cannot be written (regression: crash read as findings)', async () => {
    const unwritable = join(tmpdir(), 'devloom-no-such-dir', 'nested', 'report.json');
    const code = await main([
      'analyze',
      'test/fixtures/plain',
      '--format',
      'json',
      '-o',
      unwritable,
      '--fail-on',
      'none',
    ]);
    expect(code).toBe(2);
    expect(stderr).toContain('devloom: analysis failed:');
  }, 30000);

  it('analyzes a fixture and fails on findings at the threshold', async () => {
    const code = await main([
      'analyze',
      'test/fixtures/django-basic',
      '--format',
      'json',
      '-o',
      join(tmpdir(), 'devloom-cli-test-report.json'),
    ]);
    expect(code).toBe(1);
    expect(stderr).toContain('finding(s)');
    expect(stderr).toContain('score');

    const { readFileSync } = await import('node:fs');
    const report = JSON.parse(
      readFileSync(join(tmpdir(), 'devloom-cli-test-report.json'), 'utf8'),
    ) as {
      summary: { total: number };
    };
    expect(report.summary.total).toBeGreaterThan(0);
  }, 30000);

  it('writes a self-contained HTML dashboard with --format html', async () => {
    const target = join(tmpdir(), 'devloom-cli-test-report.html');
    const code = await main([
      'analyze',
      'test/fixtures/django-basic',
      '--format',
      'html',
      '-o',
      target,
    ]);
    expect(code).toBe(1);
    expect(stderr).toContain('finding(s)');

    const { readFileSync } = await import('node:fs');
    const report = readFileSync(target, 'utf8');
    expect(report.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(report).toContain('Workspace Doctor Report');
    expect(report).toContain('django-basic');
    expect(report).not.toContain('<script');
    // The generated dashboard must not leak the fixture's secret values.
    expect(report).not.toContain('fixture-placeholder');
  }, 30000);

  it('exits 0 with --fail-on none even with findings', async () => {
    const code = await main(['analyze', 'test/fixtures/django-basic', '--fail-on', 'none']);
    expect(code).toBe(0);
    expect(stdout).toContain('# DEVLOOM Workspace Doctor Report');
  }, 30000);

  it('notes SARIF-omitted findings on stderr', async () => {
    const code = await main([
      'analyze',
      'test/fixtures/node-basic',
      '--format',
      'sarif',
      '-o',
      join(tmpdir(), 'devloom-cli-test.sarif'),
      '--fail-on',
      'none',
    ]);
    expect(code).toBe(0);
    expect(stderr).toContain('need a file path for SARIF');
    const { readFileSync } = await import('node:fs');
    const sarif = JSON.parse(readFileSync(join(tmpdir(), 'devloom-cli-test.sarif'), 'utf8')) as {
      version: string;
    };
    expect(sarif.version).toBe('2.1.0');
  }, 30000);
});
