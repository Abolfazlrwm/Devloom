import { describe, expect, it } from 'vitest';
import { runDoctor, collectFindings } from '../src/core/doctor/engine';
import type { Check, Finding, ProjectContext } from '../src/core/types';
import { FakeFs } from './helpers/fakeFs';
import { loadFixture } from './helpers/fixtures';
import { analyzeWorkspace } from '../src/core/analyzer/analyze';

function makeContext(overrides: Partial<ProjectContext> = {}): ProjectContext {
  return {
    root: '/workspace/demo',
    workspaceName: 'demo',
    files: ['package.json'],
    truncated: false,
    config: {
      maxFiles: 100,
      excluded: ['node_modules'],
      maxReadChars: 100_000,
    },
    detections: {
      languages: [],
      packageManagers: [],
      frameworks: [],
      scripts: {},
      additionalEcosystems: [],
    },
    trusted: true,
    ...overrides,
  };
}

function makeCheck(id: string, run: Check['run']): Check {
  return { id, run };
}

const okFinding: Finding = {
  id: 'demo.ok',
  severity: 'info',
  category: 'tooling',
  title: 'Everything fine',
};

const errorFinding: Finding = {
  id: 'demo.bad',
  severity: 'error',
  category: 'dependencies',
  title: 'Something broke',
  file: 'package.json',
};

describe('runDoctor', () => {
  it('runs checks in order and collects their findings', async () => {
    const calls: string[] = [];
    const checks = [
      makeCheck('a', async () => {
        calls.push('a');
        return [okFinding];
      }),
      makeCheck('b', async () => {
        calls.push('b');
        return [errorFinding];
      }),
    ];
    const results = await runDoctor(makeContext(), new FakeFs(), checks);
    expect(calls).toEqual(['a', 'b']);
    expect(results.map((r) => r.checkId)).toEqual(['a', 'b']);
    expect(results[0].findings).toEqual([okFinding]);
    expect(results[0].error).toBeUndefined();
  });

  it('isolates failing checks into CheckResult.error', async () => {
    const checks = [
      makeCheck('boom', async () => {
        throw new Error('exploded');
      }),
      makeCheck('fine', async () => [okFinding]),
    ];
    const results = await runDoctor(makeContext(), new FakeFs(), checks);
    expect(results[0]).toMatchObject({ checkId: 'boom', error: 'exploded', findings: [] });
    expect(results[1].findings).toEqual([okFinding]);
  });

  it('reports progress per check', async () => {
    const messages: string[] = [];
    await runDoctor(makeContext(), new FakeFs(), [makeCheck('only', async () => [])], {
      onProgress: (message) => messages.push(message),
    });
    expect(messages).toEqual(['Running check only (1/1)']);
  });

  it('aborts before the next check when the signal fires', async () => {
    const controller = new AbortController();
    const calls: string[] = [];
    const checks = [
      makeCheck('first', async () => {
        calls.push('first');
        controller.abort();
        return [];
      }),
      makeCheck('second', async () => {
        calls.push('second');
        return [];
      }),
    ];
    await expect(
      runDoctor(makeContext(), new FakeFs(), checks, { signal: controller.signal }),
    ).rejects.toThrow();
    expect(calls).toEqual(['first']);
  });

  it('rethrows abort errors thrown inside checks', async () => {
    const controller = new AbortController();
    const checks = [
      makeCheck('aborting', async (_ctx, _fs, signal) => {
        signal?.throwIfAborted();
        return [];
      }),
    ];
    controller.abort();
    await expect(
      runDoctor(makeContext(), new FakeFs(), checks, { signal: controller.signal }),
    ).rejects.toThrow();
  });
});

describe('collectFindings', () => {
  it('sorts findings by severity and dedupes identical entries', () => {
    const results = [
      {
        checkId: 'a',
        findings: [okFinding, errorFinding, { ...errorFinding }],
        durationMs: 1,
      },
      {
        checkId: 'b',
        findings: [{ ...errorFinding, file: 'z.js' }],
        durationMs: 1,
      },
    ];
    const findings = collectFindings(results);
    expect(findings).toHaveLength(3);
    expect(findings[0].severity).toBe('error');
    expect(findings[findings.length - 1].severity).toBe('info');
  });

  it('returns an empty list for empty results', () => {
    expect(collectFindings([])).toEqual([]);
  });
});

describe('analyzeWorkspace doctor wiring', () => {
  it('runs injected checks and surfaces their findings sorted by severity', async () => {
    const checks: readonly Check[] = [
      makeCheck('demo.info', async () => [okFinding]),
      makeCheck('demo.error', async () => [errorFinding]),
    ];
    const result = await analyzeWorkspace({
      root: '/w',
      workspaceName: 'w',
      trusted: true,
      fs: loadFixture('node-basic'),
      checks,
    });
    expect(result.checkResults.map((r) => r.checkId)).toEqual(['demo.info', 'demo.error']);
    expect(result.findings[0]).toBe(errorFinding);
    expect(result.findings).toHaveLength(2);
  });
});
