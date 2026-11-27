import { describe, expect, it } from 'vitest';
import { FakeFs } from './helpers/fakeFs';

describe('FakeFs', () => {
  it('reports existence for files and directories', async () => {
    const fs = new FakeFs().addFile('package.json', '{}').addDir('src');
    await expect(fs.exists('package.json')).resolves.toBe(true);
    await expect(fs.exists('src')).resolves.toBe(true);
    await expect(fs.exists('missing.txt')).resolves.toBe(false);
  });

  it('reads file content and resolves undefined for directories or missing paths', async () => {
    const fs = new FakeFs().addFile('a.txt', 'hello').addDir('src');
    await expect(fs.read('a.txt')).resolves.toBe('hello');
    await expect(fs.read('src')).resolves.toBeUndefined();
    await expect(fs.read('missing.txt')).resolves.toBeUndefined();
  });

  it('lists children of a directory', async () => {
    const fs = new FakeFs()
      .addFile('manage.py', '')
      .addDir('app')
      .addFile('app/__init__.py', '')
      .addFile('app/models.py', '')
      .addFile('app/sub/deep.py', '');
    await expect(fs.list('')).resolves.toEqual(['app', 'manage.py']);
    await expect(fs.list('app')).resolves.toEqual(['__init__.py', 'models.py', 'sub']);
  });

  it('rejects list on files with ENOTDIR-like errors', async () => {
    const fs = new FakeFs().addFile('package.json', '{}');
    await expect(fs.list('package.json')).rejects.toThrow(/ENOTDIR/);
  });
});
