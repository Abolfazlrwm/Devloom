import { describe, expect, it } from 'vitest';
import { FakeFs } from './helpers/fakeFs';
import { walkFiles } from '../src/core/fs/walk';

function baseFs(): FakeFs {
  return new FakeFs()
    .addFile('package.json', '{}')
    .addDir('src')
    .addFile('src/index.ts', '')
    .addDir('src/nested')
    .addFile('src/nested/deep.ts', '')
    .addDir('node_modules')
    .addFile('node_modules/left-pad/package.json', '')
    .addDir('.git')
    .addFile('.git/config', '')
    .addDir('venv')
    .addFile('venv/bin/python', '')
    .addDir('dist')
    .addFile('dist/bundle.js', '');
}

describe('walkFiles', () => {
  it('walks the tree breadth-first and returns forward-slash paths', async () => {
    const result = await walkFiles(baseFs(), { excluded: [], maxFiles: 100 });
    expect(result.files).toEqual([
      'package.json',
      '.git/config',
      'dist/bundle.js',
      'src/index.ts',
      'node_modules/left-pad/package.json',
      'src/nested/deep.ts',
      'venv/bin/python',
    ]);
    expect(result.truncated).toBe(false);
  });

  it('skips excluded directory names at every level', async () => {
    const result = await walkFiles(baseFs(), {
      excluded: ['node_modules', '.git', 'venv', 'dist'],
      maxFiles: 100,
    });
    expect(result.files).toEqual(['package.json', 'src/index.ts', 'src/nested/deep.ts']);
  });

  it('marks the result truncated when maxFiles is reached', async () => {
    const result = await walkFiles(baseFs(), { excluded: ['node_modules', '.git'], maxFiles: 2 });
    expect(result.truncated).toBe(true);
    expect(result.files.length).toBe(2);
  });

  it('stops when the abort signal fires', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      walkFiles(baseFs(), { excluded: [], maxFiles: 10, signal: controller.signal }),
    ).rejects.toThrow();
  });
});
