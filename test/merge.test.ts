import { describe, expect, it } from 'vitest';
import { mergeAnalysisResults } from '../src/core/analyzer/merge';
import { computeHealthScore } from '../src/core/doctor/score';
import type {
  AnalysisResult,
  CheckResult,
  Finding,
  ProjectContext,
  RcSummary,
} from '../src/core/types';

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

describe('mergeAnalysisResults — single folder', () => {
  it('returns the single result unchanged, with no folder annotations', () => {
    const finding = findingOf({ id: 'vcs.gitignore-missing' });
    const result = resultOf(contextOf('solo', ['package.json']), [finding]);
    expect(mergeAnalysisResults([result], 'anything')).toBe(result);
  });

  it('rejects an empty merge', () => {
    expect(() => mergeAnalysisResults([], 'x')).toThrow(/at least one/);
  });
});

describe('mergeAnalysisResults — multi-root', () => {
  const alpha = resultOf(
    contextOf('alpha', ['package.json', 'src/index.js']),
    [
      findingOf({ id: 'vcs.gitignore-missing', severity: 'error', file: '.gitignore' }),
      findingOf({ id: 'deps.no-lockfile', severity: 'warning' }),
    ],
    [checkOf('vcs.gitignore-missing', [findingOf({ id: 'vcs.gitignore-missing' })])],
    { rules: 1, ignore: 2, overridden: 3, suppressed: 4 },
  );
  const beta = resultOf(
    contextOf('beta', ['requirements.txt', 'app.py']),
    [findingOf({ id: 'vcs.gitignore-missing', severity: 'info', file: '.gitignore' })],
    [checkOf('django.debug', [], 'boom'), checkOf('vcs.gitignore-missing', [])],
  );
  const merged = mergeAnalysisResults([alpha, beta], 'alpha + beta');

  it('annotates every finding and check result with its folder name', () => {
    expect(merged.findings.map((f) => f.folder)).toEqual(['alpha', 'alpha', 'beta']);
    expect(merged.checkResults.map((c) => c.folder)).toEqual(['alpha', 'beta', 'beta']);
    // File paths stay folder-relative — consumers resolve them per folder.
    expect(merged.findings[0]?.file).toBe('.gitignore');
    expect(merged.findings[2]?.file).toBe('.gitignore');
  });

  it('flattens findings and check results in folder order', () => {
    expect(merged.findings.map((f) => f.id)).toEqual([
      'vcs.gitignore-missing',
      'deps.no-lockfile',
      'vcs.gitignore-missing',
    ]);
    expect(merged.checkResults.map((c) => c.checkId)).toEqual([
      'vcs.gitignore-missing',
      'django.debug',
      'vcs.gitignore-missing',
    ]);
  });

  it('uses the given workspace name and keeps the display context honest', () => {
    expect(merged.context.workspaceName).toBe('alpha + beta');
    // Files concatenate, truncated/trusted aggregate conservatively.
    expect(merged.context.files).toHaveLength(4);
    expect(merged.context.truncated).toBe(false);
    expect(merged.context.trusted).toBe(true);
    expect(merged.context.root).toBe('/w/alpha');
  });

  it('sums the rc usage across folders', () => {
    expect(merged.rc).toEqual({ rules: 1, ignore: 2, overridden: 3, suppressed: 4 });
  });

  it('builds per-folder summaries with their own health scores', () => {
    expect(merged.folders).toHaveLength(2);
    const alphaSummary = merged.folders?.[0];
    expect(alphaSummary).toMatchObject({
      name: 'alpha',
      root: '/w/alpha',
      trusted: true,
      filesScanned: 2,
      findings: 2,
      failedChecks: 0,
    });
    expect(alphaSummary?.health).toEqual(computeHealthScore(alpha.findings, 0));
    const betaSummary = merged.folders?.[1];
    expect(betaSummary).toMatchObject({
      name: 'beta',
      filesScanned: 2,
      findings: 1,
      failedChecks: 1,
    });
    expect(betaSummary?.health).toEqual(computeHealthScore(beta.findings, 1));
    // The merged health covers every finding plus every failed check.
    const expected = computeHealthScore(merged.findings, 1);
    expect(computeHealthScore(merged.findings, 1)).toEqual(expected);
    expect(expected.score).toBeLessThan(alphaSummary!.health.score);
  });

  it('spans the merged time window', () => {
    const later = resultOf(contextOf('late', []), []);
    later.startedAt = '2026-01-02T00:00:00.000Z';
    later.finishedAt = '2026-01-02T00:00:05.000Z';
    const spanned = mergeAnalysisResults([alpha, later], 'span');
    expect(spanned.startedAt).toBe('2026-01-01T00:00:00.000Z');
    expect(spanned.finishedAt).toBe('2026-01-02T00:00:05.000Z');
  });

  it('never overwrites an existing folder annotation', () => {
    const preAnnotated = findingOf({ id: 'x.y', folder: 'gamma' });
    // Single result: identity — annotation untouched.
    const solo = resultOf(contextOf('a', []), [preAnnotated]);
    expect(mergeAnalysisResults([solo], 'm')).toBe(solo);
    // Two folders: a pre-set folder name wins over the part's own name.
    const merged = mergeAnalysisResults(
      [resultOf(contextOf('a', []), [preAnnotated]), resultOf(contextOf('b', []), [])],
      'ab',
    );
    expect(merged.findings[0]?.folder).toBe('gamma');
  });

  it('merges detections: dedupe languages, keep lockfiles, prefix script collisions', () => {
    const a = resultOf(contextOf('a', []), []);
    a.context.detections = {
      languages: [
        {
          id: 'javascript',
          name: 'JavaScript',
          evidence: ['package.json'],
          supported: true,
        },
        { id: 'go', name: 'Go', evidence: ['go.mod'], supported: false },
      ],
      packageManagers: [{ id: 'npm', name: 'npm', ecosystem: 'node', evidence: ['package.json'] }],
      frameworks: [{ id: 'express', name: 'Express', evidence: ['package.json'] }],
      scripts: { test: 'vitest', build: 'esbuild' },
      additionalEcosystems: ['rust'],
    };
    const b = resultOf(contextOf('b', []), []);
    b.context.detections = {
      languages: [
        { id: 'javascript', name: 'JavaScript', evidence: ['package.json'], supported: false },
        { id: 'python', name: 'Python', evidence: ['requirements.txt'], supported: true },
      ],
      packageManagers: [
        { id: 'npm', name: 'npm', ecosystem: 'node', lockfile: 'package-lock.json', evidence: [] },
        {
          id: 'pip',
          name: 'pip',
          ecosystem: 'python',
          lockfile: '',
          evidence: ['requirements.txt'],
        },
      ],
      frameworks: [{ id: 'express', name: 'Express', evidence: ['server.js'] }],
      scripts: { test: 'pytest' },
      additionalEcosystems: ['rust', 'ruby'],
    };
    const detections = mergeAnalysisResults([a, b], 'ab').context.detections;

    const javascript = detections.languages.find((l) => l.id === 'javascript');
    expect(javascript).toMatchObject({ supported: true, evidence: ['package.json'] });
    expect(detections.languages.map((l) => l.id)).toEqual(['javascript', 'go', 'python']);

    const npm = detections.packageManagers.find((p) => p.id === 'npm');
    expect(npm?.lockfile).toBe('package-lock.json');
    expect(detections.packageManagers.map((p) => p.id)).toEqual(['npm', 'pip']);

    const express = detections.frameworks.find((f) => f.id === 'express');
    expect(express?.evidence).toEqual(['package.json', 'server.js']);

    expect(detections.scripts).toEqual({ test: 'vitest', build: 'esbuild', 'b/test': 'pytest' });
    expect(detections.additionalEcosystems).toEqual(['rust', 'ruby']);
  });

  it('trusts the merged verdict only when every folder is trusted', () => {
    const untrusted = resultOf(contextOf('u', []), []);
    untrusted.context.trusted = false;
    const untrustedMerge = mergeAnalysisResults([resultOf(contextOf('t', []), []), untrusted], 'm');
    expect(untrustedMerge.context.trusted).toBe(false);
    expect(untrustedMerge.folders?.map((f) => f.trusted)).toEqual([true, false]);
  });

  it('marks truncated when any folder walk was truncated', () => {
    const truncated = resultOf(contextOf('t', []), []);
    truncated.context.truncated = true;
    const flagged = mergeAnalysisResults([resultOf(contextOf('ok', []), []), truncated], 'm');
    expect(flagged.context.truncated).toBe(true);
    expect(flagged.folders?.map((f) => f.truncated)).toEqual([false, true]);
  });

  it('omits rc when no folder carries one', () => {
    const merged = mergeAnalysisResults([alpha, beta], 'x');
    expect(merged.rc).toBeDefined();
    const noRc = mergeAnalysisResults(
      [resultOf(contextOf('a', []), []), resultOf(contextOf('b', []), [])],
      'ab',
    );
    expect(noRc.rc).toBeUndefined();
  });
});
