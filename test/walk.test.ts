import { describe, expect, it } from 'vitest';
import { FakeFs } from './helpers/fakeFs';
import { walkFiles } from '../src/core/fs/walk';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NodeFileReader } from '../src/cli/nodeFileReader';
import type { DirectoryEntry, FileReader } from '../src/core/types';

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

/** Reader with typed listings over a fixed table; counts calls per method. */
function typedReader(
  table: Record<string, DirectoryEntry[]>,
): FileReader & { calls: Record<string, number> } {
  const calls = { list: 0, listEntries: 0 };
  return {
    calls,
    exists: async (path) => path in table,
    read: async () => undefined,
    list: async (path) => {
      calls.list += 1;
      const entries = table[path];
      if (entries === undefined) throw new Error(`ENOTDIR: ${path}`);
      return entries.map((e) => e.name);
    },
    listEntries: async (path) => {
      calls.listEntries += 1;
      const entries = table[path];
      if (entries === undefined) throw new Error(`ENOTDIR: ${path}`);
      return entries;
    },
  };
}

describe('walkFiles with typed listings', () => {
  const file = (name: string): DirectoryEntry => ({ name, type: 'file', symlink: false });
  const dir = (name: string): DirectoryEntry => ({ name, type: 'directory', symlink: false });

  it('uses one listEntries call per directory and no per-entry probes', async () => {
    const fs = typedReader({
      '': [file('a.ts'), file('b.ts'), dir('src')],
      src: [file('c.ts'), file('d.ts')],
    });
    const result = await walkFiles(fs, { excluded: [], maxFiles: 100 });
    expect(result.files).toEqual(['a.ts', 'b.ts', 'src/c.ts', 'src/d.ts']);
    expect(fs.calls).toEqual({ list: 0, listEntries: 2 });
  });

  it('does not descend into symlinked directories but keeps symlinked files', async () => {
    const fs = typedReader({
      '': [
        file('package.json'),
        { name: 'loop', type: 'directory', symlink: true },
        { name: '.env', type: 'file', symlink: true },
        { name: 'dangling', type: 'other', symlink: true },
      ],
      // Reachable only through the link: must never be listed.
      loop: [file('never.ts')],
    });
    const result = await walkFiles(fs, { excluded: [], maxFiles: 100 });
    expect(result.files).toEqual(['package.json', '.env']);
    expect(fs.calls.listEntries).toBe(1);
  });
});

describe('walkFiles on the real filesystem (NodeFileReader)', () => {
  it('terminates on a directory link loop and stays inside the root', async () => {
    const root = mkdtempSync(join(tmpdir(), 'devloom-walk-'));
    const outside = mkdtempSync(join(tmpdir(), 'devloom-outside-'));
    try {
      mkdirSync(join(root, 'src'));
      writeFileSync(join(root, 'src', 'index.ts'), 'export {};\n');
      writeFileSync(join(outside, 'secret.txt'), 'outside\n');
      // 'junction' needs no privileges on Windows and is ignored elsewhere.
      symlinkSync(root, join(root, 'src', 'loop'), 'junction');
      symlinkSync(outside, join(root, 'escape'), 'junction');

      const result = await walkFiles(new NodeFileReader(root), { excluded: [], maxFiles: 1000 });
      expect(result.truncated).toBe(false);
      expect(result.files).toEqual(['src/index.ts']);
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });
});
