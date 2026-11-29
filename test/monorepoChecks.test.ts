import { describe, expect, it } from 'vitest';
import { monorepoChecks } from '../src/core/doctor/checks/monorepo';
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
  return byId(monorepoChecks).get(id)!.run(ctx, fs);
}

describe('monorepo.workspace-dead', () => {
  it('flags a workspace glob matching no packages', async () => {
    const ctx = makeCtx(['package.json', 'packages/ui/package.json']);
    const fs = new FakeFs().addFile(
      'package.json',
      '{"name":"root","private":true,"workspaces":["packages/*","apps/*"]}',
    );
    const findings = await runCheck('monorepo.workspace-dead', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ id: 'monorepo.workspace-glob-dead', severity: 'warning' });
    expect(findings[0].detail).toContain('apps/*');
  });

  it('flags a literal workspace path without a package.json', async () => {
    const ctx = makeCtx(['package.json', 'packages/ui/package.json', 'tools/build.js']);
    const fs = new FakeFs().addFile(
      'package.json',
      '{"name":"root","workspaces":["packages/*","tools"]}',
    );
    const findings = await runCheck('monorepo.workspace-dead', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ id: 'monorepo.workspace-path-missing', severity: 'error' });
  });

  it('reads pnpm-workspace.yaml patterns', async () => {
    const ctx = makeCtx(['pnpm-workspace.yaml', 'package.json', 'packages/ui/package.json']);
    const fs = new FakeFs()
      .addFile('package.json', '{"name":"root","private":true}')
      .addFile('pnpm-workspace.yaml', 'packages:\n  - "packages/*"\n  - "apps/*"\n');
    const findings = await runCheck('monorepo.workspace-dead', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].file).toBe('pnpm-workspace.yaml');
  });

  it('ignores excluded globs', async () => {
    const ctx = makeCtx(['package.json', 'packages/ui/package.json', 'packages/dist/package.json']);
    const fs = new FakeFs().addFile(
      'package.json',
      '{"workspaces":["packages/*","!packages/dist"]}',
    );
    expect(await runCheck('monorepo.workspace-dead', ctx, fs)).toEqual([]);
  });

  it('stays silent for single-package projects', async () => {
    const ctx = makeCtx(['package.json', 'src/index.js']);
    const fs = new FakeFs().addFile('package.json', '{"name":"demo"}');
    expect(await runCheck('monorepo.workspace-dead', ctx, fs)).toEqual([]);
  });
});

describe('monorepo.package-metadata', () => {
  it('flags duplicate package names', async () => {
    const ctx = makeCtx([
      'package.json',
      'packages/ui/package.json',
      'packages/ui-v2/package.json',
    ]);
    const fs = new FakeFs()
      .addFile('package.json', '{"name":"root","private":true,"workspaces":["packages/*"]}')
      .addFile('packages/ui/package.json', '{"name":"@demo/ui","version":"1.0.0"}')
      .addFile('packages/ui-v2/package.json', '{"name":"@demo/ui","version":"2.0.0"}');
    const findings = await runCheck('monorepo.package-metadata', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ id: 'monorepo.duplicate-package-name', severity: 'error' });
    expect(findings[0].detail).toContain('packages/ui-v2/package.json');
  });

  it('flags missing name and version separately', async () => {
    const ctx = makeCtx(['package.json', 'packages/ui/package.json']);
    const fs = new FakeFs()
      .addFile('package.json', '{"name":"root","private":true,"workspaces":["packages/*"]}')
      .addFile('packages/ui/package.json', '{"main":"index.js"}');
    const findings = await runCheck('monorepo.package-metadata', ctx, fs);
    expect(findings).toHaveLength(2);
    const ids = findings.map((f) => f.id);
    expect(ids).toContain('monorepo.package-metadata-missing');
    const missingName = findings.find((f) => f.title.includes('no name'));
    const missingVersion = findings.find((f) => f.title.includes('no version'));
    expect(missingName?.severity).toBe('warning');
    expect(missingVersion?.severity).toBe('hint');
  });

  it('accepts complete metadata', async () => {
    const ctx = makeCtx(['package.json', 'packages/ui/package.json']);
    const fs = new FakeFs()
      .addFile('package.json', '{"name":"root","private":true,"workspaces":["packages/*"]}')
      .addFile('packages/ui/package.json', '{"name":"@demo/ui","version":"1.0.0"}');
    expect(await runCheck('monorepo.package-metadata', ctx, fs)).toEqual([]);
  });
});

describe('monorepo.mixed-package-managers', () => {
  it('flags an npm lockfile inside a pnpm monorepo', async () => {
    const ctx = makeCtx([
      'package.json',
      'pnpm-lock.yaml',
      'pnpm-workspace.yaml',
      'packages/ui/package.json',
      'packages/ui/package-lock.json',
    ]);
    const fs = new FakeFs().addFile('package.json', '{"name":"root","private":true}');
    const findings = await runCheck('monorepo.mixed-package-managers', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].title).toContain('npm, but the root uses pnpm');
  });

  it('flags nested lockfiles without a root lockfile', async () => {
    const ctx = makeCtx(['package.json', 'packages/ui/package.json', 'packages/ui/yarn.lock']);
    const fs = new FakeFs().addFile('package.json', '{"workspaces":["packages/*"]}');
    const findings = await runCheck('monorepo.mixed-package-managers', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].title).toContain('without a root lockfile');
  });

  it('stays silent for lockfile-free monorepos', async () => {
    const ctx = makeCtx(['package.json', 'packages/ui/package.json']);
    const fs = new FakeFs().addFile('package.json', '{"workspaces":["packages/*"]}');
    expect(await runCheck('monorepo.mixed-package-managers', ctx, fs)).toEqual([]);
  });
});

describe('monorepo.root-not-private', () => {
  it('flags a publishable monorepo root', async () => {
    const ctx = makeCtx(['package.json', 'packages/ui/package.json']);
    const fs = new FakeFs()
      .addFile('package.json', '{"name":"@demo/monorepo","workspaces":["packages/*"]}')
      .addFile('packages/ui/package.json', '{"name":"@demo/ui","version":"1.0.0"}');
    const findings = await runCheck('monorepo.root-not-private', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ severity: 'warning', category: 'security' });
    expect(findings[0].fix?.text).toBe('"private": true');
  });

  it('accepts a private root', async () => {
    const ctx = makeCtx(['package.json', 'packages/ui/package.json']);
    const fs = new FakeFs()
      .addFile(
        'package.json',
        '{"name":"@demo/monorepo","private":true,"workspaces":["packages/*"]}',
      )
      .addFile('packages/ui/package.json', '{"name":"@demo/ui","version":"1.0.0"}');
    expect(await runCheck('monorepo.root-not-private', ctx, fs)).toEqual([]);
  });

  it('stays silent outside monorepos', async () => {
    const ctx = makeCtx(['package.json']);
    const fs = new FakeFs().addFile('package.json', '{"name":"demo"}');
    expect(await runCheck('monorepo.root-not-private', ctx, fs)).toEqual([]);
  });
});
