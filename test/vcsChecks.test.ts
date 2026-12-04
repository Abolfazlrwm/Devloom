import { describe, expect, it } from 'vitest';
import { vcsChecks } from '../src/core/doctor/checks/vcs';
import type { Check, Detections, LanguageDetection, ProjectContext } from '../src/core/types';
import { FakeFs } from './helpers/fakeFs';

const LANGS: Record<string, LanguageDetection> = {
  js: { id: 'javascript', name: 'JavaScript', evidence: [], supported: true },
  ts: { id: 'typescript', name: 'TypeScript', evidence: [], supported: true },
  py: { id: 'python', name: 'Python', evidence: [], supported: true },
};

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

async function runCheck(id: string, ctx: ProjectContext, fs: FakeFs) {
  return byId(vcsChecks).get(id)!.run(ctx, fs);
}

describe('vcs.gitignore-missing', () => {
  it('warns for project-shaped workspaces without .gitignore', async () => {
    const ctx = makeCtx(['package.json', 'src/index.js'], { languages: [LANGS.js] });
    const findings = await runCheck('vcs.gitignore-missing', ctx, new FakeFs());
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ severity: 'warning', category: 'vcs' });
    expect(findings[0].fix?.text).toContain('node_modules/');
  });

  it('suggests python entries for python projects', async () => {
    const ctx = makeCtx(['requirements.txt', 'app/settings.py'], { languages: [LANGS.py] });
    const fs = new FakeFs().addFile('requirements.txt', 'django==5.0\n');
    const findings = await runCheck('vcs.gitignore-missing', ctx, fs);
    expect(findings[0].fix?.text).toContain('__pycache__/');
    expect(findings[0].fix?.text).not.toContain('node_modules/');
  });

  it('stays silent when .gitignore exists', async () => {
    const ctx = makeCtx(['package.json', '.gitignore', 'src/index.js']);
    expect(await runCheck('vcs.gitignore-missing', ctx, new FakeFs())).toEqual([]);
  });

  it('stays silent for non-project folders', async () => {
    const ctx = makeCtx(['notes.txt', 'photo.jpg']);
    expect(await runCheck('vcs.gitignore-missing', ctx, new FakeFs())).toEqual([]);
  });
});

describe('vcs.env-not-ignored', () => {
  it('flags nested env files that no rule covers', async () => {
    const ctx = makeCtx(['.gitignore', 'backend/.env', 'package.json']);
    const fs = new FakeFs().addFile('.gitignore', 'node_modules/\n');
    const findings = await runCheck('vcs.env-not-ignored', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      id: 'vcs.env-not-ignored',
      severity: 'error',
      category: 'security',
      file: 'backend/.env',
    });
  });

  it('flags env variants at the root (.env.local)', async () => {
    const ctx = makeCtx(['.gitignore', '.env.local', '.env.example']);
    const fs = new FakeFs().addFile('.gitignore', '.env\n');
    const findings = await runCheck('vcs.env-not-ignored', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].file).toBe('.env.local');
  });

  it('accepts wildcard and double-star coverage', async () => {
    const ctx = makeCtx(['.gitignore', '.env.local', 'backend/.env']);
    const fs = new FakeFs().addFile('.gitignore', '.env*\n!.env.example\n');
    expect(await runCheck('vcs.env-not-ignored', ctx, fs)).toEqual([]);

    const fsStar = new FakeFs().addFile('.gitignore', '**/.env\n');
    expect(
      await runCheck('vcs.env-not-ignored', makeCtx(['.gitignore', 'backend/.env']), fsStar),
    ).toEqual([]);
  });

  it('ignores committed templates like .env.example', async () => {
    const ctx = makeCtx(['.gitignore', '.env.example', '.env.sample']);
    const fs = new FakeFs().addFile('.gitignore', 'nothing-relevant\n');
    expect(await runCheck('vcs.env-not-ignored', ctx, fs)).toEqual([]);
  });

  it('does not duplicate the root .env finding owned by env.gitignore-env', async () => {
    const ctx = makeCtx(['.env', '.gitignore']);
    const fs = new FakeFs().addFile('.gitignore', 'logs/\n');
    expect(await runCheck('vcs.env-not-ignored', ctx, fs)).toEqual([]);
  });
});

describe('vcs.dependencies-dir-not-ignored', () => {
  it('warns when node_modules exists without a covering rule', async () => {
    const ctx = makeCtx(['package.json', '.gitignore']);
    const fs = new FakeFs().addDir('node_modules').addFile('.gitignore', '*.log\n');
    const findings = await runCheck('vcs.dependencies-dir-not-ignored', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].title).toContain('node_modules');
    expect(findings[0].fix?.text).toBe('node_modules/');
  });

  it('accepts directory and plain rules', async () => {
    for (const rule of ['node_modules/', 'node_modules', '/node_modules/']) {
      const ctx = makeCtx(['package.json', '.gitignore']);
      const fs = new FakeFs().addDir('node_modules').addFile('.gitignore', `${rule}\n`);
      expect(await runCheck('vcs.dependencies-dir-not-ignored', ctx, fs)).toEqual([]);
    }
  });

  it('stays silent when the folder does not exist on disk', async () => {
    const ctx = makeCtx(['package.json', '.gitignore']);
    const fs = new FakeFs().addFile('.gitignore', '*.log\n');
    expect(await runCheck('vcs.dependencies-dir-not-ignored', ctx, fs)).toEqual([]);
  });
});

describe('vcs.os-junk-tracked', () => {
  it('reports OS metadata files with a per-file fix', async () => {
    const ctx = makeCtx(['.gitignore', 'src/index.js', 'src/.DS_Store', 'Thumbs.db']);
    const findings = await runCheck('vcs.os-junk-tracked', ctx, new FakeFs());
    expect(findings).toHaveLength(2);
    const paths = findings.map((f) => f.file).sort();
    expect(paths).toEqual(['Thumbs.db', 'src/.DS_Store']);
    expect(findings[0].severity).toBe('hint');
  });

  it('stays silent for clean workspaces', async () => {
    const ctx = makeCtx(['.gitignore', 'src/index.js']);
    expect(await runCheck('vcs.os-junk-tracked', ctx, new FakeFs())).toEqual([]);
  });
});

describe('copy-only fix previews', () => {
  it('previews a full .gitignore creation for missing ignore files', async () => {
    const ctx = makeCtx(['package.json', 'src/index.js'], { languages: [LANGS.js] });
    const findings = await runCheck('vcs.gitignore-missing', ctx, new FakeFs());
    const preview = findings[0].fix?.preview;
    expect(preview).toMatchObject({ file: '.gitignore', before: '', language: 'ignore' });
    expect(preview?.after).toContain('node_modules/');
    expect(preview?.after.endsWith('\n')).toBe(true);
  });

  it('previews an env-ignore append on top of the existing .gitignore', async () => {
    const ctx = makeCtx(['.gitignore', '.env.local']);
    const fs = new FakeFs().addFile('.gitignore', 'node_modules/\n');
    const findings = await runCheck('vcs.env-not-ignored', ctx, fs);
    const preview = findings[0].fix?.preview;
    expect(preview?.file).toBe('.gitignore');
    expect(preview?.before).toBe('node_modules/\n');
    expect(preview?.after).toContain('node_modules/\n');
    expect(preview?.after).toContain('.env*');
    expect(preview?.after).toContain('!.env.example');
  });

  it('previews creating .gitignore when the env file has no ignore file', async () => {
    const ctx = makeCtx(['package.json', '.env.local'], { languages: [LANGS.js] });
    const findings = await runCheck('vcs.env-not-ignored', ctx, new FakeFs());
    const preview = findings[0].fix?.preview;
    expect(preview?.before).toBe('');
    expect(preview?.after).toBe('.env*\n!.env.example\n');
  });

  it('previews a dependency-dir append with the existing content intact', async () => {
    const ctx = makeCtx(['.gitignore', 'node_modules/whatever']);
    const fs = new FakeFs().addFile('.gitignore', 'dist/\n').addDir('node_modules');
    const findings = await runCheck('vcs.dependencies-dir-not-ignored', ctx, fs);
    expect(findings).toHaveLength(1);
    const preview = findings[0].fix?.preview;
    expect(preview?.before).toBe('dist/\n');
    expect(preview?.after.startsWith('dist/\n')).toBe(true);
    expect(preview?.after).toContain('node_modules/');
    expect(preview?.after).not.toContain('dist//');
  });

  it('normalizes a missing trailing newline before appending', async () => {
    const ctx = makeCtx(['.gitignore', 'node_modules/whatever']);
    const fs = new FakeFs().addFile('.gitignore', 'dist/').addDir('node_modules');
    const findings = await runCheck('vcs.dependencies-dir-not-ignored', ctx, fs);
    expect(findings).toHaveLength(1);
    const preview = findings[0].fix?.preview;
    expect(preview?.before).toBe('dist/');
    expect(preview?.after.startsWith('dist/\n\n# DEVLOOM')).toBe(true);
  });
});

describe('vcs.lockfile-ignored', () => {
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
    new Map(vcsChecks.map((c) => [c.id, c] as const)).get('vcs.lockfile-ignored')!.run(ctx, fs);

  it('warns when a lockfile matches an ignore rule, with a cleaned preview', async () => {
    const { ctx, fs } = setup({
      '.gitignore': 'node_modules/\npackage-lock.json\n',
      'package-lock.json': '{}\n',
      'package.json': '{}\n',
    });
    const findings = await run(ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      severity: 'warning',
      category: 'vcs',
      file: 'package-lock.json',
    });
    expect(findings[0].fix?.preview?.after).not.toContain('package-lock.json');
    expect(findings[0].fix?.preview?.after).toContain('node_modules/');
  });

  it('matches nested lockfiles through basename patterns', async () => {
    const { ctx, fs } = setup({
      '.gitignore': 'pnpm-lock.yaml\n',
      'packages/app/pnpm-lock.yaml': 'lockfileVersion: 9\n',
    });
    const findings = await run(ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].file).toBe('packages/app/pnpm-lock.yaml');
  });

  it('passes committed lockfiles', async () => {
    const { ctx, fs } = setup({
      '.gitignore': 'node_modules/\n',
      'pnpm-lock.yaml': 'lockfileVersion: 9\n',
    });
    expect(await run(ctx, fs)).toHaveLength(0);
  });

  it('stays silent when there is no .gitignore', async () => {
    const { ctx, fs } = setup({ 'package-lock.json': '{}\n' });
    expect(await run(ctx, fs)).toHaveLength(0);
  });
});
