import { describe, expect, it } from 'vitest';
import { containerChecks } from '../src/core/doctor/checks/container';
import type { Check, Detections, ProjectContext } from '../src/core/types';
import { FakeFs } from './helpers/fakeFs';

function makeCtx(
  files: string[],
  fileContents: Record<string, string> = {},
  detections: Partial<Detections> = {},
): ProjectContext {
  const fs = new FakeFs();
  for (const file of files) fs.addFile(file, fileContents[file] ?? '');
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
const runCheck = (ctx: ProjectContext, fs: FakeFs) =>
  byId(containerChecks).get('container.dockerignore-missing')!.run(ctx, fs);

describe('container.dockerignore-missing', () => {
  it('warns when a Dockerfile has no .dockerignore', async () => {
    const ctx = makeCtx(['Dockerfile', 'package.json']);
    const fs = new FakeFs();
    fs.addFile('Dockerfile', 'FROM node:20\nRUN npm ci\n');
    const findings = await runCheck(ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      severity: 'warning',
      category: 'security',
      file: 'Dockerfile',
    });
  });

  it('ships a stack-tailored copy-only preview for the new .dockerignore', async () => {
    const ctx = makeCtx(
      ['Dockerfile', 'requirements.txt'],
      { Dockerfile: 'FROM python:3.12\nWORKDIR /app\nCOPY . .\n' },
      {
        languages: [
          { id: 'python', name: 'Python', evidence: ['requirements.txt'], supported: true },
        ],
      },
    );
    const fs = new FakeFs();
    fs.addFile('Dockerfile', 'FROM python:3.12\nWORKDIR /app\nCOPY . .\n');
    const findings = await runCheck(ctx, fs);
    const fix = findings[0]?.fix;
    expect(fix?.text).toContain('__pycache__/');
    expect(fix?.text).toContain('.env');
    expect(fix?.text).not.toContain('node_modules/');
    expect(fix?.preview).toMatchObject({ file: '.dockerignore', before: '', language: 'ignore' });
    expect(fix?.preview?.after.endsWith('\n')).toBe(true);
  });

  it('names COPY . . in the detail when the Dockerfile copies the context', async () => {
    const ctx = makeCtx(['Dockerfile'], { Dockerfile: 'FROM alpine\nCOPY --chown=app . .\n' });
    const fs = new FakeFs();
    fs.addFile('Dockerfile', 'FROM alpine\nCOPY --chown=app . .\n');
    const findings = await runCheck(ctx, fs);
    expect(findings[0]?.detail).toContain('COPY . .');
  });

  it('keeps a generic detail when the context is not copied wholesale', async () => {
    const ctx = makeCtx(['Dockerfile'], { Dockerfile: 'FROM alpine\nCOPY app/ /app/\n' });
    const fs = new FakeFs();
    fs.addFile('Dockerfile', 'FROM alpine\nCOPY app/ /app/\n');
    const findings = await runCheck(ctx, fs);
    expect(findings[0]?.detail).not.toContain('COPY . .');
  });

  it('stays silent when .dockerignore sits next to the Dockerfile', async () => {
    const ctx = makeCtx(['Dockerfile', '.dockerignore']);
    const fs = new FakeFs();
    fs.addFile('Dockerfile', 'FROM alpine\nCOPY . .\n');
    fs.addFile('.dockerignore', '.git\n');
    expect(await runCheck(ctx, fs)).toEqual([]);
  });

  it('accepts the root .dockerignore for a nested Dockerfile', async () => {
    const ctx = makeCtx(['docker/app.Dockerfile', '.dockerignore']);
    const fs = new FakeFs();
    fs.addFile('docker/app.Dockerfile', 'FROM alpine\nCOPY . .\n');
    fs.addFile('.dockerignore', '.git\n');
    expect(await runCheck(ctx, fs)).toEqual([]);
  });

  it('stays silent when there is no Dockerfile at all', async () => {
    const ctx = makeCtx(['package.json', 'docker-compose.yml']);
    expect(await runCheck(ctx, new FakeFs())).toEqual([]);
  });

  it('ignores Dockerfiles nested deeper than three levels', async () => {
    const ctx = makeCtx(['vendor/bundle/a/b/Dockerfile']);
    expect(await runCheck(ctx, new FakeFs())).toEqual([]);
  });
});
