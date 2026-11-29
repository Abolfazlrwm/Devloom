import { describe, expect, it } from 'vitest';
import { tsconfigChecks } from '../src/core/doctor/checks/tsconfig';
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
  return byId(tsconfigChecks).get(id)!.run(ctx, fs);
}

describe('tsconfig.missing', () => {
  it('flags TypeScript files without a tsconfig', async () => {
    const ctx = makeCtx(['src/main.ts', 'src/util.tsx', 'README.md']);
    const fs = new FakeFs();
    const findings = await runCheck('tsconfig.missing', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      severity: 'warning',
      category: 'tooling',
      id: 'tsconfig.missing',
    });
    expect(findings[0].detail).toContain('2 TypeScript files');
    expect(findings[0].fix?.text).toContain('"strict": true');
  });

  it('stays silent when a tsconfig exists', async () => {
    const ctx = makeCtx(['src/main.ts', 'tsconfig.json']);
    const fs = new FakeFs().addFile('tsconfig.json', '{"compilerOptions":{"strict":true}}');
    expect(await runCheck('tsconfig.missing', ctx, fs)).toEqual([]);
  });

  it('ignores plain JavaScript projects', async () => {
    const ctx = makeCtx(['src/main.js', 'package.json']);
    const fs = new FakeFs().addFile('package.json', '{"name":"demo"}');
    expect(await runCheck('tsconfig.missing', ctx, fs)).toEqual([]);
  });
});

describe('tsconfig.strict-off', () => {
  it('flags strict missing entirely', async () => {
    const ctx = makeCtx(['src/a.ts', 'tsconfig.json']);
    const fs = new FakeFs().addFile('tsconfig.json', '{"compilerOptions":{"target":"ES2022"}}');
    const findings = await runCheck('tsconfig.strict-off', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].title).toContain('not enabled');
    expect(findings[0].fix?.text).toBe('"strict": true');
  });

  it('flags strict explicitly false', async () => {
    const ctx = makeCtx(['src/a.ts', 'tsconfig.json']);
    const fs = new FakeFs().addFile('tsconfig.json', '{"compilerOptions":{"strict":false}}');
    const findings = await runCheck('tsconfig.strict-off', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].title).toContain('explicitly disabled');
  });

  it('accepts strict true', async () => {
    const ctx = makeCtx(['src/a.ts', 'tsconfig.json']);
    const fs = new FakeFs().addFile('tsconfig.json', '{"compilerOptions":{"strict":true}}');
    expect(await runCheck('tsconfig.strict-off', ctx, fs)).toEqual([]);
  });

  it('accepts strict inherited from a local base config', async () => {
    const ctx = makeCtx(['src/a.ts', 'tsconfig.json', 'tsconfig.base.json']);
    const fs = new FakeFs()
      .addFile('tsconfig.json', '{"extends":"./tsconfig.base.json"}')
      .addFile('tsconfig.base.json', '{"compilerOptions":{"strict":true}}');
    expect(await runCheck('tsconfig.strict-off', ctx, fs)).toEqual([]);
  });

  it('stays silent when strict comes from an unreadable npm preset', async () => {
    const ctx = makeCtx(['src/a.ts', 'tsconfig.json']);
    const fs = new FakeFs().addFile('tsconfig.json', '{"extends":"@tsconfig/node18"}');
    expect(await runCheck('tsconfig.strict-off', ctx, fs)).toEqual([]);
  });

  it('flags strict false that shadows a strict base', async () => {
    const ctx = makeCtx(['src/a.ts', 'tsconfig.json', 'tsconfig.base.json']);
    const fs = new FakeFs()
      .addFile(
        'tsconfig.json',
        '{"extends":"./tsconfig.base.json","compilerOptions":{"strict":false}}',
      )
      .addFile('tsconfig.base.json', '{"compilerOptions":{"strict":true}}');
    const findings = await runCheck('tsconfig.strict-off', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].title).toContain('explicitly disabled');
  });

  it('parses JSONC with comments and trailing commas', async () => {
    const ctx = makeCtx(['src/a.ts', 'tsconfig.json']);
    const fs = new FakeFs().addFile(
      'tsconfig.json',
      '{\n  // strict is off on purpose\n  "compilerOptions": {\n    "target": "ES2022",\n  },\n}\n',
    );
    const findings = await runCheck('tsconfig.strict-off', ctx, fs);
    expect(findings).toHaveLength(1);
  });

  it('reports unparseable configs instead of guessing', async () => {
    const ctx = makeCtx(['src/a.ts', 'tsconfig.json']);
    const fs = new FakeFs().addFile('tsconfig.json', '{"compilerOptions": broken');
    const findings = await runCheck('tsconfig.strict-off', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].id).toBe('tsconfig.parse-failed');
  });
});

describe('tsconfig.extends-missing', () => {
  it('flags a missing local extends target', async () => {
    const ctx = makeCtx(['src/a.ts', 'tsconfig.json']);
    const fs = new FakeFs().addFile('tsconfig.json', '{"extends":"./tsconfig.base.json"}');
    const findings = await runCheck('tsconfig.extends-missing', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ severity: 'error', category: 'tooling' });
    expect(findings[0].detail).toContain('tsconfig.base.json');
  });

  it('accepts an existing extends target', async () => {
    const ctx = makeCtx(['src/a.ts', 'tsconfig.json', 'tsconfig.base.json']);
    const fs = new FakeFs()
      .addFile('tsconfig.json', '{"extends":"./tsconfig.base.json"}')
      .addFile('tsconfig.base.json', '{"compilerOptions":{"strict":true}}');
    expect(await runCheck('tsconfig.extends-missing', ctx, fs)).toEqual([]);
  });

  it('ignores npm package extends', async () => {
    const ctx = makeCtx(['src/a.ts', 'tsconfig.json']);
    const fs = new FakeFs().addFile(
      'tsconfig.json',
      '{"extends":"@tsconfig/strictest/tsconfig.json"}',
    );
    expect(await runCheck('tsconfig.extends-missing', ctx, fs)).toEqual([]);
  });

  it('resolves extends directories to tsconfig.json', async () => {
    const ctx = makeCtx(['src/a.ts', 'packages/app/tsconfig.json', 'tsconfig.json']);
    const fs = new FakeFs()
      .addFile('tsconfig.json', '{"extends":"./packages/app/tsconfig"}')
      .addFile('packages/app/tsconfig.json', '{"compilerOptions":{"strict":true}}');
    expect(await runCheck('tsconfig.extends-missing', ctx, fs)).toEqual([]);
  });

  it('ignores framework-generated extends targets like .nuxt', async () => {
    // VueUse pattern: playgrounds/nuxt/tsconfig.json extends ./.nuxt/tsconfig.json,
    // which Nuxt generates at dev time and never commits.
    const ctx = makeCtx(['playgrounds/nuxt/tsconfig.json', 'playgrounds/nuxt/app.vue']);
    const fs = new FakeFs().addFile(
      'playgrounds/nuxt/tsconfig.json',
      '{"extends":"./.nuxt/tsconfig.json"}',
    );
    expect(await runCheck('tsconfig.extends-missing', ctx, fs)).toEqual([]);
  });
});

describe('tsconfig.include-missing', () => {
  it('flags a literal include entry that matches nothing', async () => {
    const ctx = makeCtx(['tsconfig.json', 'src/other.ts']);
    const fs = new FakeFs().addFile('tsconfig.json', '{"include":["srC"]}');
    const findings = await runCheck('tsconfig.include-missing', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].detail).toContain('compiles nothing');
  });

  it('accepts an existing directory entry', async () => {
    const ctx = makeCtx(['tsconfig.json', 'src/main.ts']);
    const fs = new FakeFs().addFile('tsconfig.json', '{"include":["src"]}');
    expect(await runCheck('tsconfig.include-missing', ctx, fs)).toEqual([]);
  });

  it('skips glob entries', async () => {
    const ctx = makeCtx(['tsconfig.json']);
    const fs = new FakeFs().addFile('tsconfig.json', '{"include":["src/**/*.ts"]}');
    expect(await runCheck('tsconfig.include-missing', ctx, fs)).toEqual([]);
  });
});

describe('tsconfig.target-legacy', () => {
  it('hints on ES5 targets', async () => {
    const ctx = makeCtx(['src/a.ts', 'tsconfig.json']);
    const fs = new FakeFs().addFile(
      'tsconfig.json',
      '{"compilerOptions":{"target":"es5","strict":true}}',
    );
    const findings = await runCheck('tsconfig.target-legacy', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('hint');
    expect(findings[0].fix?.text).toBe('"target": "ES2022"');
  });

  it('stays silent for modern targets', async () => {
    const ctx = makeCtx(['src/a.ts', 'tsconfig.json']);
    const fs = new FakeFs().addFile(
      'tsconfig.json',
      '{"compilerOptions":{"target":"ES2022","strict":true}}',
    );
    expect(await runCheck('tsconfig.target-legacy', ctx, fs)).toEqual([]);
  });
});
