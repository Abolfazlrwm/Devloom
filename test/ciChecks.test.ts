import { describe, expect, it } from 'vitest';
import { ciChecks } from '../src/core/doctor/checks/ci';
import type { Check, Detections, ProjectContext } from '../src/core/types';
import { FakeFs } from './helpers/fakeFs';

function makeCtx(files: string[], detections: Partial<Detections> = {}): ProjectContext {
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
      ...detections,
    },
    trusted: true,
  };
}

const byId = (checks: readonly Check[]) => new Map(checks.map((c) => [c.id, c] as const));
const runCheck = (ctx: ProjectContext, fs: FakeFs = new FakeFs()) =>
  byId(ciChecks).get('ci.config-missing')!.run(ctx, fs);

describe('ci.config-missing', () => {
  it('informs for a code project without any CI configuration', async () => {
    const ctx = makeCtx(['package.json', 'src/index.js']);
    const findings = await runCheck(ctx);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ severity: 'info', category: 'tooling' });
    expect(findings[0].fix?.text).toContain('actions/checkout@v4');
    expect(findings[0].fix?.text).toContain('name: CI');
  });

  it('tailors the Node starter to the detected package manager and test script', async () => {
    const ctx = makeCtx(['package.json', 'pnpm-lock.yaml', 'src/index.ts'], {
      languages: [
        { id: 'typescript', name: 'TypeScript', evidence: ['tsconfig.json'], supported: true },
      ],
      packageManagers: [
        {
          id: 'pnpm',
          name: 'pnpm',
          ecosystem: 'node',
          lockfile: 'pnpm-lock.yaml',
          evidence: ['pnpm-lock.yaml'],
        },
      ],
      scripts: { test: 'vitest run' },
    });
    const findings = await runCheck(ctx);
    expect(findings[0].fix?.text).toContain('pnpm install --frozen-lockfile');
    expect(findings[0].fix?.text).toContain('- run: pnpm test');
  });

  it('drops the test step when package.json has no test script', async () => {
    const ctx = makeCtx(['package.json']);
    const findings = await runCheck(ctx);
    expect(findings[0].fix?.text).not.toContain('npm test');
  });

  it('uses npm ci for a plain npm project', async () => {
    const ctx = makeCtx(['package.json', 'package-lock.json'], {
      packageManagers: [
        {
          id: 'npm',
          name: 'npm',
          ecosystem: 'node',
          lockfile: 'package-lock.json',
          evidence: ['package-lock.json'],
        },
      ],
      scripts: { test: 'node --test' },
    });
    const findings = await runCheck(ctx);
    expect(findings[0].fix?.text).toContain('- run: npm ci');
    expect(findings[0].fix?.text).toContain('- run: npm test');
  });

  it('prescribes a Python starter with pytest for requirements.txt projects', async () => {
    const ctx = makeCtx(['requirements.txt', 'app.py'], {
      languages: [{ id: 'python', name: 'Python', evidence: ['app.py'], supported: true }],
    });
    const findings = await runCheck(ctx);
    expect(findings[0].fix?.text).toContain('actions/setup-python@v5');
    expect(findings[0].fix?.text).toContain('pip install -r requirements.txt');
    expect(findings[0].fix?.text).toContain('python -m pytest');
  });

  it('switches to manage.py test for Django projects', async () => {
    const ctx = makeCtx(['requirements.txt', 'manage.py'], {
      languages: [{ id: 'python', name: 'Python', evidence: ['manage.py'], supported: true }],
      frameworks: [{ id: 'django', name: 'Django', evidence: ['manage.py'] }],
    });
    const findings = await runCheck(ctx);
    expect(findings[0].fix?.text).toContain('python manage.py test');
  });

  it('stays silent for every recognized CI system', async () => {
    const cases: string[] = [
      '.github/workflows/ci.yml',
      'sub/.github/workflows/release.yaml',
      '.gitlab-ci.yml',
      '.circleci/config.yml',
      'azure-pipelines.yml',
      'bitbucket-pipelines.yml',
      '.travis.yml',
      '.drone.yml',
      '.woodpecker.yml',
      'Jenkinsfile',
      'ops/Jenkinsfile.build',
    ];
    for (const file of cases) {
      const ctx = makeCtx(['package.json', file]);
      expect(await runCheck(ctx)).toEqual([]);
    }
  });

  it('stays silent for non-project folders', async () => {
    const ctx = makeCtx(['holiday.jpg', 'notes.txt']);
    expect(await runCheck(ctx)).toEqual([]);
  });
});

describe('CI starter regression: the branches line', () => {
  it('emits valid YAML with [main] for Node projects', async () => {
    const ctx = makeCtx(['package.json']);
    const findings = await runCheck(ctx);
    expect(findings[0].fix?.text).toContain('branches: [main]');
    expect(findings[0].fix?.text).not.toContain('branches: ain]');
  });

  it('emits valid YAML with [main] for Python projects', async () => {
    const ctx = makeCtx(['requirements.txt']);
    const findings = await runCheck(ctx);
    expect(findings[0].fix?.text).toContain('branches: [main]');
    expect(findings[0].fix?.text).not.toContain('branches: ain]');
  });
});

describe('ci.secrets-in-workflow', () => {
  const setup = (workflow: string) => {
    const fs = new FakeFs();
    fs.addFile('.github/workflows/ci.yml', workflow);
    fs.addFile('package.json', '{}');
    const ctx: ProjectContext = {
      root: '/w/demo',
      workspaceName: 'demo',
      files: ['.github/workflows/ci.yml', 'package.json'],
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
  const run = (id: string, ctx: ProjectContext, fs: FakeFs) =>
    new Map(ciChecks.map((c) => [c.id, c] as const)).get(id)!.run(ctx, fs);

  it('warns on literal step secrets and never echoes the value', async () => {
    const { ctx, fs } = setup(
      'name: CI\non: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: make\n        env:\n          API_TOKEN: hunter2literal\n',
    );
    const findings = await run('ci.secrets-in-workflow', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ severity: 'warning', category: 'security', line: 9 });
    expect(findings[0].detail).toContain('API_TOKEN');
    expect(JSON.stringify(findings[0])).not.toContain('hunter2literal');
    expect(findings[0].fix?.text).toContain('${{ secrets.API_TOKEN }}');
  });

  it('passes expression references, numbers and cache keys', async () => {
    const { ctx, fs } = setup(
      [
        'name: CI',
        'on: push',
        'env:',
        '  GLOBAL_FLAG: 1',
        'jobs:',
        '  build:',
        '    runs-on: ubuntu-latest',
        '    env:',
        '      API_TOKEN: ${{ secrets.API_TOKEN }}',
        '    steps:',
        '      - uses: actions/setup-node@v4',
        '        with:',
        '          node-version: 20',
        '          cache: pnpm',
        '      - uses: actions/cache@v4',
        '        with:',
        "          key: node-${{ hashFiles('pnpm-lock.yaml') }}",
        '      - run: pnpm install',
      ].join('\n') + '\n',
    );
    expect(await run('ci.secrets-in-workflow', ctx, fs)).toHaveLength(0);
    expect(await run('ci.cache-hint', ctx, fs)).toHaveLength(0);
  });

  it('ignores unparseable workflow YAML', async () => {
    const { ctx, fs } = setup('jobs:\n\t- broken\t\n');
    expect(await run('ci.secrets-in-workflow', ctx, fs)).toHaveLength(0);
  });
});

describe('ci.cache-hint', () => {
  const setup = (workflow: string) => {
    const fs = new FakeFs();
    fs.addFile('.github/workflows/ci.yml', workflow);
    fs.addFile('package.json', '{}');
    const ctx: ProjectContext = {
      root: '/w/demo',
      workspaceName: 'demo',
      files: ['.github/workflows/ci.yml', 'package.json'],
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
    new Map(ciChecks.map((c) => [c.id, c] as const)).get('ci.cache-hint')!.run(ctx, fs);

  it('hints when dependencies install without any cache', async () => {
    const { ctx, fs } = setup(
      'name: CI\non: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-node@v4\n        with:\n          node-version: 20\n      - run: npm ci\n',
    );
    const findings = await run(ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ severity: 'hint', category: 'tooling' });
    expect(findings[0].fix?.text).toContain('cache: npm');
  });

  it('uses the pip flavor for python-only workflows', async () => {
    const { ctx, fs } = setup(
      'name: CI\non: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/setup-python@v5\n        with:\n          python-version: "3.12"\n      - run: pip install -r requirements.txt\n',
    );
    const findings = await run(ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].fix?.text).toContain('cache: pip');
  });

  it('stays silent without installs', async () => {
    const { ctx, fs } = setup(
      'name: CI\non: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n',
    );
    expect(await run(ctx, fs)).toHaveLength(0);
  });
});
