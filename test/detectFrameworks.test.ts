import { describe, expect, it } from 'vitest';
import { detectFrameworks } from '../src/core/analyzer/detectFrameworks';
import { collectScripts } from '../src/core/analyzer/collectScripts';
import { DEFAULT_ANALYSIS_CONFIG } from '../src/core/types';
import { walkFiles } from '../src/core/fs/walk';
import { FakeFs } from './helpers/fakeFs';
import { loadFixture } from './helpers/fixtures';

const MAX_CHARS = DEFAULT_ANALYSIS_CONFIG.maxReadChars;

async function walked(name: string) {
  const fs = loadFixture(name);
  const files = (
    await walkFiles(fs, { excluded: DEFAULT_ANALYSIS_CONFIG.excluded, maxFiles: 5000 })
  ).files;
  return { fs, files };
}

describe('detectFrameworks', () => {
  it('detects Django in the django-basic fixture', async () => {
    const { fs, files } = await walked('django-basic');
    const frameworks = await detectFrameworks(files, fs, MAX_CHARS);
    const django = frameworks.find((f) => f.id === 'django');
    expect(django).toBeDefined();
    expect(django?.evidence).toContain('manage.py');
    expect(django?.evidence).toContain('requirements.txt');
  });

  it('detects Express in the node-basic fixture', async () => {
    const { fs, files } = await walked('node-basic');
    const frameworks = await detectFrameworks(files, fs, MAX_CHARS);
    expect(frameworks.map((f) => f.id)).toEqual(['express']);
  });

  it('detects node frameworks from dependencies', async () => {
    const fs = new FakeFs().addFile(
      'package.json',
      JSON.stringify({
        dependencies: { next: '^14.0.0', react: '^18.0.0' },
        devDependencies: { vite: '^5.0.0' },
      }),
    );
    const frameworks = await detectFrameworks(['package.json'], fs, MAX_CHARS);
    expect(frameworks.map((f) => f.id).sort()).toEqual(['next', 'react', 'vite']);
  });

  it('detects Flask and FastAPI from python imports', async () => {
    const fs = new FakeFs()
      .addFile('app.py', 'from flask import Flask\n\napp = Flask(__name__)\n')
      .addFile('api.py', 'from fastapi import FastAPI\n\napi = FastAPI()\n')
      .addFile('other.py', 'print("nothing")\n');
    const frameworks = await detectFrameworks(['app.py', 'api.py', 'other.py'], fs, MAX_CHARS);
    expect(frameworks.map((f) => f.id).sort()).toEqual(['fastapi', 'flask']);
  });

  it('detects NestJS via the scoped core dependency', async () => {
    const fs = new FakeFs().addFile(
      'package.json',
      JSON.stringify({ dependencies: { '@nestjs/core': '^10.0.0' } }),
    );
    const frameworks = await detectFrameworks(['package.json'], fs, MAX_CHARS);
    expect(frameworks.map((f) => f.id)).toEqual(['nestjs']);
  });

  it('returns nothing for plain workspaces', async () => {
    const fs = new FakeFs().addFile('README.md', 'hi');
    const frameworks = await detectFrameworks(['README.md'], fs, MAX_CHARS);
    expect(frameworks).toEqual([]);
  });
});

describe('collectScripts', () => {
  it('collects scripts from node-basic', async () => {
    const { fs, files } = await walked('node-basic');
    const scripts = await collectScripts(files, fs, MAX_CHARS);
    expect(scripts).toEqual({ dev: 'node src/index.js', test: 'node --test' });
  });

  it('returns an empty record without package.json', async () => {
    const fs = loadFixture('django-basic');
    const scripts = await collectScripts(['manage.py'], fs, MAX_CHARS);
    expect(scripts).toEqual({});
  });
});
