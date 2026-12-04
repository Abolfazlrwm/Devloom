import { describe, expect, it } from 'vitest';
import { nodeChecks } from '../src/core/doctor/checks/node';
import type { Check, Detections, ProjectContext } from '../src/core/types';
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
      ...({} as Partial<Detections>),
    },
    trusted: true,
  };
}

const byId = (checks: readonly Check[]) => new Map(checks.map((c) => [c.id, c] as const));
const run = (ctx: ProjectContext, fs: FakeFs) =>
  byId(nodeChecks).get('node.entry-missing')!.run(ctx, fs);

describe('node.entry-missing', () => {
  it('warns when main points at a missing file, with the manifest line', async () => {
    const fs = new FakeFs();
    fs.addFile('package.json', '{\n  "name": "demo",\n  "main": "dist/index.js"\n}\n');
    const findings = await run(makeCtx(['package.json']), fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      severity: 'warning',
      category: 'dependencies',
      file: 'package.json',
    });
    expect(findings[0].line).toBe(3);
    expect(findings[0].detail).toContain('"main": "dist/index.js"');
  });

  it('accepts an existing main', async () => {
    const fs = new FakeFs();
    fs.addFile('package.json', '{ "main": "dist/index.js" }');
    fs.addFile('dist/index.js', 'export {};\n');
    expect(await run(makeCtx(['package.json', 'dist/index.js']), fs)).toHaveLength(0);
  });

  it('resolves extension-less main candidates', async () => {
    const fs = new FakeFs();
    fs.addFile('package.json', '{ "main": "lib/index" }');
    fs.addFile('lib/index.js', 'module.exports = {};\n');
    expect(await run(makeCtx(['package.json', 'lib/index.js']), fs)).toHaveLength(0);
  });

  it('flags missing bin targets in both string and map form', async () => {
    const fs = new FakeFs();
    fs.addFile('package.json', '{ "name": "demo", "bin": "cli.js" }');
    const stringForm = await run(makeCtx(['package.json']), fs);
    expect(stringForm).toHaveLength(1);
    expect(stringForm[0].detail).toContain('"bin": "cli.js"');

    const fs2 = new FakeFs();
    fs2.addFile('package.json', '{ "bin": { "demo": "bin/demo.js" } }');
    const mapForm = await run(makeCtx(['package.json']), fs2);
    expect(mapForm).toHaveLength(1);
    expect(mapForm[0].detail).toContain('"bin": "bin/demo.js"');
  });

  it('checks nested exports targets but skips wildcard patterns', async () => {
    const fs = new FakeFs();
    fs.addFile(
      'package.json',
      '{ "exports": { ".": "./dist/main.js", "./utils": { "import": "./dist/utils.mjs" }, "./*": "./dist/*.js" } }',
    );
    const findings = await run(makeCtx(['package.json']), fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].detail).toContain('"exports": "./dist/main.js"');
    expect(findings[0].detail).toContain('"exports": "./dist/utils.mjs"');
    expect(findings[0].detail).not.toContain('*');
  });

  it('stays silent when every entry resolves', async () => {
    const fs = new FakeFs();
    fs.addFile('package.json', '{ "main": "dist/index.js", "types": "dist/index.d.ts" }');
    fs.addFile('dist/index.js', 'export {};\n');
    fs.addFile('dist/index.d.ts', 'export {};\n');
    expect(
      await run(makeCtx(['package.json', 'dist/index.js', 'dist/index.d.ts']), fs),
    ).toHaveLength(0);
  });

  it('ignores workspaces without package.json', async () => {
    expect(await run(makeCtx(['src/index.js']), new FakeFs())).toHaveLength(0);
  });

  it('survives an unparseable package.json', async () => {
    const fs = new FakeFs();
    fs.addFile('package.json', '{ not json');
    expect(await run(makeCtx(['package.json']), fs)).toHaveLength(0);
  });
});
