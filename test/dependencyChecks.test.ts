import { describe, expect, it } from 'vitest';
import { dependencyChecks } from '../src/core/doctor/checks/dependencies';
import type { Check, PackageManagerDetection, ProjectContext } from '../src/core/types';
import { FakeFs } from './helpers/fakeFs';
import { analyzeWorkspace } from '../src/core/analyzer/analyze';
import { loadFixture } from './helpers/fixtures';

function pm(id: string, lockfile?: string): PackageManagerDetection {
  return {
    id,
    name: id,
    ecosystem: 'node',
    ...(lockfile === undefined ? {} : { lockfile }),
    evidence: [lockfile ?? 'package.json'],
  };
}

function makeCtx(files: string[], pms: PackageManagerDetection[] = []): ProjectContext {
  return {
    root: '/w/demo',
    workspaceName: 'demo',
    files,
    truncated: false,
    config: { maxFiles: 1000, excluded: [], maxReadChars: 100_000 },
    detections: {
      languages: [],
      packageManagers: pms,
      frameworks: [],
      scripts: {},
      additionalEcosystems: [],
    },
    trusted: true,
  };
}

const byId = (checks: readonly Check[]) => new Map(checks.map((c) => [c.id, c] as const));

describe('dependency checks', () => {
  it('flags missing node_modules with an install fix', async () => {
    const ctx = makeCtx(['package.json', 'pnpm-lock.yaml'], [pm('pnpm', 'pnpm-lock.yaml')]);
    const fs = new FakeFs()
      .addFile('package.json', '{"packageManager":"pnpm@9.15.9"}')
      .addFile('pnpm-lock.yaml', '');
    const findings = await byId(dependencyChecks).get('deps.node-modules-missing')!.run(ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      severity: 'error',
      file: 'pnpm-lock.yaml',
      fix: { text: 'pnpm install' },
    });
  });

  it('stays silent when node_modules exists', async () => {
    const ctx = makeCtx(['package.json', 'package-lock.json'], [pm('npm', 'package-lock.json')]);
    const fs = new FakeFs()
      .addFile('package.json', '{}')
      .addFile('package-lock.json', '{}')
      .addDir('node_modules')
      .addFile('node_modules/.package-lock.json', '{}');
    const findings = await byId(dependencyChecks).get('deps.node-modules-missing')!.run(ctx, fs);
    expect(findings).toEqual([]);
  });

  it('flags missing lockfiles with a warning', async () => {
    const ctx = makeCtx(['package.json'], []);
    const fs = new FakeFs().addFile('package.json', '{}');
    const findings = await byId(dependencyChecks).get('deps.no-lockfile')!.run(ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ severity: 'warning', fix: { text: 'pnpm install' } });
  });

  it('flags multiple node lockfiles and prefers the declared package manager', async () => {
    const ctx = makeCtx(
      ['package.json', 'pnpm-lock.yaml', 'package-lock.json', 'yarn.lock'],
      [pm('pnpm', 'pnpm-lock.yaml')],
    );
    const fs = new FakeFs()
      .addFile('package.json', '{"packageManager":"pnpm@9.15.9"}')
      .addFile('pnpm-lock.yaml', '')
      .addFile('package-lock.json', '{}')
      .addFile('yarn.lock', '');
    const findings = await byId(dependencyChecks).get('deps.multiple-lockfiles')!.run(ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].detail).toContain('yarn.lock');
    expect(findings[0].fix?.text).toContain('package-lock.json');
    expect(findings[0].fix?.text).toContain('yarn.lock');
    expect(findings[0].fix?.text).not.toContain('pnpm-lock.yaml');
  });

  it('flags packageManager field mismatches', async () => {
    const ctx = makeCtx(['package.json', 'pnpm-lock.yaml'], [pm('pnpm', 'pnpm-lock.yaml')]);
    const fs = new FakeFs()
      .addFile('package.json', '{"packageManager":"npm@10.0.0"}')
      .addFile('pnpm-lock.yaml', '');
    const findings = await byId(dependencyChecks).get('deps.pm-mismatch')!.run(ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ severity: 'warning', file: 'package.json' });
  });

  it('flags multiple python dependency sources', async () => {
    const ctx = makeCtx(['requirements.txt', 'poetry.lock'], []);
    const fs = new FakeFs().addFile('requirements.txt', 'django').addFile('poetry.lock', '');
    const findings = await byId(dependencyChecks).get('deps.python-multiple-sources')!.run(ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('warning');
    expect(findings[0].detail).toContain('requirements.txt');
    expect(findings[0].detail).toContain('poetry.lock');
  });

  it('flags invalid package.json', async () => {
    const ctx = makeCtx(['package.json'], []);
    const fs = new FakeFs().addFile('package.json', '{oops');
    const findings = await byId(dependencyChecks).get('deps.package-json-invalid')!.run(ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('error');
  });

  it('leaves pure python workspaces untouched', async () => {
    const ctx = makeCtx(['manage.py', 'requirements.txt'], []);
    const fs = new FakeFs().addFile('manage.py', '').addFile('requirements.txt', 'django==5.0');
    const all = [];
    for (const check of dependencyChecks) {
      all.push(...(await check.run(ctx, fs)));
    }
    expect(all).toEqual([]);
  });
});

describe('dependency checks through analyzeWorkspace', () => {
  it('detects the missing node_modules in node-basic', async () => {
    const result = await analyzeWorkspace({
      root: '/w/node-basic',
      workspaceName: 'node-basic',
      trusted: true,
      fs: loadFixture('node-basic'),
    });
    const ids = result.findings.map((f) => f.id);
    expect(ids).toContain('deps.node-modules-missing');
    expect(result.findings[0].severity).toBe('error');
  });
});

describe('deps.requirements-unpinned', () => {
  const setup = (contents: Record<string, string>) => {
    const fs = new FakeFs();
    for (const [file, content] of Object.entries(contents)) fs.addFile(file, content);
    const ctx: ProjectContext = {
      root: '/w/demo',
      workspaceName: 'demo',
      files: Object.keys(contents),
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
    return { ctx, fs };
  };
  const run = (ctx: ProjectContext, fs: FakeFs) =>
    new Map(dependencyChecks.map((c) => [c.id, c] as const))
      .get('deps.requirements-unpinned')!
      .run(ctx, fs);

  it('warns with the first offending line', async () => {
    const { ctx, fs } = setup({ 'requirements.txt': 'Django\nflask\nflask>=2\n' });
    const findings = await run(ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      severity: 'warning',
      category: 'dependencies',
      file: 'requirements.txt',
      line: 1,
    });
    expect(findings[0].title).toContain('2 requirements are unpinned');
    expect(findings[0].detail).toContain('"Django"');
  });

  it('passes pinned requirements', async () => {
    const { ctx, fs } = setup({
      'requirements.txt': 'Django==5.0.6\nflask>=2.0,<3\nrequests~=2.31\n',
    });
    expect(await run(ctx, fs)).toHaveLength(0);
  });

  it('skips options, comments, editables and direct URLs', async () => {
    const { ctx, fs } = setup({
      'requirements.txt':
        '-r base.txt\n-e .\n--index-url https://pypi.example/simple\n# just a comment\ndjango @ https://example.com/django.whl\n',
    });
    expect(await run(ctx, fs)).toHaveLength(0);
  });

  it('counts marker-only names as unpinned', async () => {
    const { ctx, fs } = setup({ 'requirements.txt': 'appnope; sys_platform == "darwin"\n' });
    const findings = await run(ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].line).toBe(1);
  });
});

describe('deps.non-registry-deps', () => {
  const setup = (contents: Record<string, string>) => {
    const fs = new FakeFs();
    for (const [file, content] of Object.entries(contents)) fs.addFile(file, content);
    const ctx: ProjectContext = {
      root: '/w/demo',
      workspaceName: 'demo',
      files: Object.keys(contents),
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
    return { ctx, fs };
  };
  const run = (ctx: ProjectContext, fs: FakeFs) =>
    new Map(dependencyChecks.map((c) => [c.id, c] as const))
      .get('deps.non-registry-deps')!
      .run(ctx, fs);

  it('infos on git refs and moving dist-tags', async () => {
    const { ctx, fs } = setup({
      'package.json':
        '{\n  "name": "demo",\n  "dependencies": {\n    "left-pad": "github:user/left-pad",\n    "scanner": "latest",\n    "ok": "^1.2.3"\n  }\n}\n',
    });
    const findings = await run(ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      severity: 'info',
      category: 'dependencies',
      file: 'package.json',
    });
    expect(findings[0].title).toContain('2 dependencies are installed off the registry');
    expect(findings[0].detail).toContain('left-pad@github:user/left-pad');
    expect(findings[0].line).toBe(4);
  });

  it('ignores workspace protocol and pinned registry specs', async () => {
    const { ctx, fs } = setup({
      'package.json': '{ "dependencies": { "inner": "workspace:^", "outer": "^1.0.0" } }',
    });
    expect(await run(ctx, fs)).toHaveLength(0);
  });
});
