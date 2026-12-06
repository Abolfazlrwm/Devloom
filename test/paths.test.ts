import { describe, expect, it } from 'vitest';
import { dirnameOf, resolveWorkspacePath } from '../src/core/fs/paths';
import { tsconfigChecks } from '../src/core/doctor/checks/tsconfig';
import { dockerComposeChecks } from '../src/core/doctor/checks/dockerCompose';
import type { Check } from '../src/core/types';
import { FakeFs } from './helpers/fakeFs';
import { makeContext } from './helpers/fixtures';

const check = (checks: readonly Check[], id: string): Check => {
  const found = checks.find((c) => c.id === id);
  if (found === undefined) throw new Error(`no check ${id}`);
  return found;
};

describe('resolveWorkspacePath', () => {
  it('resolves relative references inside the workspace', () => {
    expect(resolveWorkspacePath('', './tsconfig.base.json')).toBe('tsconfig.base.json');
    expect(resolveWorkspacePath('packages/a', '../b/tsconfig.json')).toBe(
      'packages/b/tsconfig.json',
    );
    expect(resolveWorkspacePath('deploy', '.env')).toBe('deploy/.env');
    expect(resolveWorkspacePath('', '.')).toBe('');
  });

  it('accepts backslash separators', () => {
    expect(resolveWorkspacePath('deploy', '.\\config\\app.env')).toBe('deploy/config/app.env');
  });

  it('returns undefined for references that climb above the root', () => {
    expect(resolveWorkspacePath('', '../tsconfig.base.json')).toBeUndefined();
    expect(resolveWorkspacePath('packages/a', '../../../x.json')).toBeUndefined();
  });

  it('returns undefined for absolute and home-relative references', () => {
    expect(resolveWorkspacePath('', '/etc/app.env')).toBeUndefined();
    expect(resolveWorkspacePath('', 'C:\\env\\app.env')).toBeUndefined();
    expect(resolveWorkspacePath('', '~/app.env')).toBeUndefined();
  });

  it('dirnameOf returns the containing directory', () => {
    expect(dirnameOf('a/b/c.json')).toBe('a/b');
    expect(dirnameOf('c.json')).toBe('');
  });
});

describe('references that leave the workspace are not reported as missing', () => {
  it('tsconfig.extends-missing stays silent for ../ outside the root (monorepo package)', async () => {
    const files = ['tsconfig.json', 'src/index.ts'];
    const fs = new FakeFs()
      .addFile('tsconfig.json', '{ "extends": "../../tsconfig.base.json" }')
      // A same-named file inside the package must not be mistaken for the target.
      .addFile('src/index.ts', 'export {};');
    const findings = await check(tsconfigChecks, 'tsconfig.extends-missing').run(
      makeContext({ files }),
      fs,
    );
    expect(findings).toEqual([]);
  });

  it('tsconfig.extends-missing still reports a missing in-workspace target', async () => {
    const files = ['tsconfig.json', 'src/index.ts'];
    const fs = new FakeFs()
      .addFile('tsconfig.json', '{ "extends": "./configs/base.json" }')
      .addFile('src/index.ts', 'export {};');
    const findings = await check(tsconfigChecks, 'tsconfig.extends-missing').run(
      makeContext({ files }),
      fs,
    );
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('error');
  });

  it('tsconfig.include-missing stays silent for include entries outside the root', async () => {
    const files = ['tsconfig.json', 'src/index.ts'];
    const fs = new FakeFs()
      .addFile('tsconfig.json', '{ "include": ["src", "../shared/types"] }')
      .addFile('src/index.ts', 'export {};');
    const findings = await check(tsconfigChecks, 'tsconfig.include-missing').run(
      makeContext({ files }),
      fs,
    );
    expect(findings).toEqual([]);
  });

  it('compose.env-file-missing ignores absolute and parent-directory env files', async () => {
    const compose = [
      'services:',
      '  api:',
      '    image: node:20',
      '    env_file:',
      '      - ../shared.env',
      '      - /etc/api.env',
      '      - ./missing.env',
    ].join('\n');
    const fs = new FakeFs().addFile('compose.yaml', compose);
    const findings = await check(dockerComposeChecks, 'compose.env-file-missing').run(
      makeContext({ files: ['compose.yaml'] }),
      fs,
    );
    expect(findings).toHaveLength(1);
    expect(findings[0].detail).toContain('"./missing.env"');
  });
});

describe('compose.port-public', () => {
  it('covers RabbitMQ (regression: a stray space made the pattern unmatchable)', async () => {
    const compose = [
      'services:',
      '  mq:',
      '    image: rabbitmq:3-management',
      '    ports:',
      '      - "5672:5672"',
    ].join('\n');
    const fs = new FakeFs().addFile('compose.yaml', compose);
    const findings = await check(dockerComposeChecks, 'compose.port-public').run(
      makeContext({ files: ['compose.yaml'] }),
      fs,
    );
    expect(findings).toHaveLength(1);
    expect(findings[0].title).toContain('"mq"');
  });
});
