import { describe, expect, it } from 'vitest';
import { environmentChecks } from '../src/core/doctor/checks/environment';
import { gitignoreCoversEnv, parseEnvKeyNames } from '../src/core/doctor/envKeys';
import type { Check, ProjectContext } from '../src/core/types';
import { FakeFs } from './helpers/fakeFs';
import { analyzeWorkspace } from '../src/core/analyzer/analyze';
import { loadFixture } from './helpers/fixtures';

function makeCtx(files: string[], trusted = true): ProjectContext {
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
    trusted,
  };
}

const byId = (checks: readonly Check[]) => new Map(checks.map((c) => [c.id, c] as const));

describe('parseEnvKeyNames', () => {
  it('extracts unique key names and drops values', () => {
    const keys = parseEnvKeyNames(
      '# comment\nSECRET_KEY=super-secret-value\nexport DEBUG=True\nA=1\nA=2\ninvalid line\n',
    );
    expect(keys).toEqual(['SECRET_KEY', 'DEBUG', 'A']);
  });

  it('returns nothing for empty content', () => {
    expect(parseEnvKeyNames('')).toEqual([]);
    expect(parseEnvKeyNames('# only comments\n\n')).toEqual([]);
  });
});

describe('gitignoreCoversEnv', () => {
  it.each(['.env', '/.env', '.env/', '*.env', '**/.env'])('matches %s', (line) => {
    expect(gitignoreCoversEnv(`${line}\n`)).toBe(true);
  });

  it('does not match .env.example or unrelated lines', () => {
    expect(gitignoreCoversEnv('.env.example\nnode_modules\n')).toBe(false);
    expect(gitignoreCoversEnv('# .env commented out\n')).toBe(false);
  });
});

describe('environment checks', () => {
  it('flags .env without gitignore coverage', async () => {
    const ctx = makeCtx(['.env', '.gitignore']);
    const fs = new FakeFs().addFile('.env', 'A=1\n').addFile('.gitignore', 'node_modules\n');
    const findings = await byId(environmentChecks).get('env.gitignore-env')!.run(ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      severity: 'error',
      category: 'security',
      file: '.gitignore',
    });
    expect(findings[0].fix?.text).toContain('.env');
  });

  it('stays silent when gitignore covers .env', async () => {
    const ctx = makeCtx(['.env', '.gitignore']);
    const fs = new FakeFs().addFile('.env', 'A=1\n').addFile('.gitignore', 'node_modules\n.env\n');
    const findings = await byId(environmentChecks).get('env.gitignore-env')!.run(ctx, fs);
    expect(findings).toEqual([]);
  });

  it('flags missing .gitignore file entirely', async () => {
    const ctx = makeCtx(['.env']);
    const fs = new FakeFs().addFile('.env', 'A=1\n');
    const findings = await byId(environmentChecks).get('env.gitignore-env')!.run(ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].detail).toContain('without a .gitignore');
  });

  it('suggests an example template with key names only', async () => {
    const ctx = makeCtx(['.env']);
    const fs = new FakeFs().addFile('.env', 'SECRET_KEY=super-secret-value\nDEBUG=True\n');
    const findings = await byId(environmentChecks).get('env.example-missing')!.run(ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].fix?.text).toBe('SECRET_KEY=\nDEBUG=\n');
    expect(JSON.stringify(findings)).not.toContain('super-secret-value');
  });

  it('reports out-of-sync key names without values', async () => {
    const ctx = makeCtx(['.env', '.env.example']);
    const fs = new FakeFs()
      .addFile('.env', 'SECRET_KEY=hush\nDATABASE_URL=postgres://user:pass@host/db\n')
      .addFile('.env.example', 'SECRET_KEY=\n');
    const findings = await byId(environmentChecks).get('env.example-out-of-sync')!.run(ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].detail).toContain('DATABASE_URL');
    expect(findings[0].fix?.text).toBe('DATABASE_URL=\n');
    expect(JSON.stringify(findings)).not.toContain('hush');
    expect(JSON.stringify(findings)).not.toContain('postgres://');
  });

  it('skips env content checks in untrusted workspaces', async () => {
    const ctx = makeCtx(['.env', '.env.example'], false);
    const fs = new FakeFs().addFile('.env', 'A=1\n').addFile('.env.example', 'B=\n');
    const contentFindings = [
      ...(await byId(environmentChecks).get('env.example-missing')!.run(ctx, fs)),
      ...(await byId(environmentChecks).get('env.example-out-of-sync')!.run(ctx, fs)),
    ];
    expect(contentFindings).toEqual([]);
  });

  it('flags a missing python virtual environment', async () => {
    const ctx = makeCtx(['manage.py', 'requirements.txt']);
    ctx.detections.languages.push({
      id: 'python',
      name: 'Python',
      evidence: ['manage.py'],
      supported: true,
    });
    const fs = new FakeFs().addFile('manage.py', '').addFile('requirements.txt', 'django\n');
    const findings = await byId(environmentChecks).get('env.venv-missing')!.run(ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('info');
    expect(findings[0].fix?.text).toContain('python -m venv .venv');
    expect(findings[0].fix?.text).toContain('.venv\\Scripts\\activate');
    expect(findings[0].fix?.text).toContain('source .venv/bin/activate');
  });

  it('accepts both venv and .venv directories', async () => {
    for (const venvDir of ['venv', '.venv']) {
      const ctx = makeCtx(['manage.py', 'requirements.txt']);
      ctx.detections.languages.push({
        id: 'python',
        name: 'Python',
        evidence: ['manage.py'],
        supported: true,
      });
      const fs = new FakeFs()
        .addFile('manage.py', '')
        .addFile('requirements.txt', 'django\n')
        .addDir(venvDir)
        .addFile(`${venvDir}/bin/python`, '');
      const findings = await byId(environmentChecks).get('env.venv-missing')!.run(ctx, fs);
      expect(findings, venvDir).toEqual([]);
    }
  });

  it('ignores non-python workspaces', async () => {
    const ctx = makeCtx(['package.json']);
    const fs = new FakeFs().addFile('package.json', '{}');
    const findings = await byId(environmentChecks).get('env.venv-missing')!.run(ctx, fs);
    expect(findings).toEqual([]);
  });
});

describe('environment checks through analyzeWorkspace', () => {
  it('finds the expected env findings in django-basic without leaking values', async () => {
    const result = await analyzeWorkspace({
      root: '/w/django-basic',
      workspaceName: 'django-basic',
      trusted: true,
      fs: loadFixture('django-basic'),
    });
    const ids = result.findings.map((f) => f.id);
    expect(ids).toContain('env.gitignore-env');
    expect(ids).toContain('env.example-out-of-sync');
    expect(ids).toContain('env.venv-missing');
    const serialized = JSON.stringify(result.findings);
    expect(serialized).not.toContain('fixture-placeholder');
    expect(serialized).not.toContain('fixture:fixture');
  });
});
