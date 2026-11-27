import { describe, expect, it } from 'vitest';
import { readTextFile } from '../src/core/fs/read';
import { FakeFs } from './helpers/fakeFs';

describe('readTextFile', () => {
  it('reads regular text files', async () => {
    const fs = new FakeFs().addFile('README.md', '# devloom');
    await expect(readTextFile(fs, 'README.md', { maxChars: 100 })).resolves.toBe('# devloom');
  });

  it('resolves undefined for missing files and directories', async () => {
    const fs = new FakeFs().addDir('src');
    await expect(readTextFile(fs, 'nope.md', { maxChars: 100 })).resolves.toBeUndefined();
    await expect(readTextFile(fs, 'src', { maxChars: 100 })).resolves.toBeUndefined();
  });

  it('skips files larger than maxChars', async () => {
    const fs = new FakeFs().addFile('big.txt', 'x'.repeat(50));
    await expect(readTextFile(fs, 'big.txt', { maxChars: 10 })).resolves.toBeUndefined();
    await expect(readTextFile(fs, 'big.txt', { maxChars: 60 })).resolves.toBe('x'.repeat(50));
  });

  it('skips files containing NUL bytes as binary', async () => {
    const fs = new FakeFs().addFile('blob.bin', 'a\u0000b');
    await expect(readTextFile(fs, 'blob.bin', { maxChars: 100 })).resolves.toBeUndefined();
  });

  it('honors abort signals', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      readTextFile(new FakeFs(), 'README.md', { maxChars: 10 }, controller.signal),
    ).rejects.toThrow();
  });
});
