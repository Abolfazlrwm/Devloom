import { describe, expect, it } from 'vitest';
import { repoHygieneChecks } from '../src/core/doctor/checks/repoHygiene';
import type { Check, ProjectContext } from '../src/core/types';
import { FakeFs } from './helpers/fakeFs';

function makeCtx(files: string[]): ProjectContext {
  return {
    root: '/w/demo',
    workspaceName: 'demo',
    files,
    truncated: false,
    config: { maxFiles: 1000, excluded: [], maxReadChars: 100_000 },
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

const byId = (checks: readonly Check[]) => new Map(checks.map((c) => [c.id, c] as const));

async function runCheck(id: string, ctx: ProjectContext, fs: FakeFs) {
  return byId(repoHygieneChecks).get(id)!.run(ctx, fs);
}

describe('repo.readme-missing', () => {
  it('warns for code projects without any readme', async () => {
    const ctx = makeCtx(['package.json', 'src/index.js']);
    const findings = await runCheck('repo.readme-missing', ctx, new FakeFs());
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ severity: 'warning', category: 'tooling' });
  });

  it('accepts common readme spellings', async () => {
    for (const readme of ['README.md', 'readme.rst', 'Readme']) {
      const ctx = makeCtx(['package.json', readme]);
      expect(await runCheck('repo.readme-missing', ctx, new FakeFs())).toEqual([]);
    }
  });

  it('stays silent for non-project folders', async () => {
    const ctx = makeCtx(['holiday.jpg', 'notes.txt']);
    expect(await runCheck('repo.readme-missing', ctx, new FakeFs())).toEqual([]);
  });
});

describe('repo.license-missing', () => {
  it('hints for code projects without a license file', async () => {
    const ctx = makeCtx(['requirements.txt', 'app.py']);
    const findings = await runCheck('repo.license-missing', ctx, new FakeFs());
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('hint');
  });

  it('accepts LICENSE, COPYING and UNLICENSE spellings', async () => {
    for (const file of ['LICENSE', 'LICENSE.md', 'COPYING.txt', 'UNLICENSE']) {
      const ctx = makeCtx(['package.json', file]);
      expect(await runCheck('repo.license-missing', ctx, new FakeFs())).toEqual([]);
    }
  });
});

describe('repo.no-test-script', () => {
  it('flags package.json without a test script', async () => {
    const ctx = makeCtx(['package.json']);
    const fs = new FakeFs().addFile('package.json', '{"name":"demo","scripts":{"dev":"vite"}}');
    const findings = await runCheck('repo.no-test-script', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ severity: 'info', file: 'package.json' });
    expect(findings[0].fix?.text).toContain('"test"');
  });

  it('suggests a scripts block when none exists', async () => {
    const ctx = makeCtx(['package.json']);
    const fs = new FakeFs().addFile('package.json', '{"name":"demo"}');
    const findings = await runCheck('repo.no-test-script', ctx, fs);
    expect(findings[0].detail).toContain('No scripts block');
  });

  it('stays silent when a test script exists', async () => {
    const ctx = makeCtx(['package.json']);
    const fs = new FakeFs().addFile(
      'package.json',
      '{"scripts":{"test":"vitest run","dev":"vite"}}',
    );
    expect(await runCheck('repo.no-test-script', ctx, fs)).toEqual([]);
  });

  it('ignores workspaces without package.json', async () => {
    const ctx = makeCtx(['requirements.txt', 'app.py']);
    expect(await runCheck('repo.no-test-script', ctx, new FakeFs())).toEqual([]);
  });
});
