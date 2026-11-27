import type { FileReader } from '../../src/core/types';

interface FakeFsEntry {
  type: 'file' | 'dir';
  content?: string;
}

/**
 * In-memory `FileReader` used by the test suite.
 *
 * Paths are workspace-relative with forward slashes, mirroring the semantics
 * documented in `src/core/types.ts`: `read` resolves `undefined` for missing
 * files and directories, `list` rejects for non-directories.
 */
export class FakeFs implements FileReader {
  private readonly entries = new Map<string, FakeFsEntry>();

  private normalize(path: string): string {
    return path.replace(/\/+/g, '/').replace(/^\//, '').replace(/\/$/, '');
  }

  /** Registers every intermediate segment as a directory, like a real filesystem. */
  private ensureParents(normalized: string): void {
    const segments = normalized.split('/');
    segments.pop();
    let current = '';
    for (const segment of segments) {
      current = current === '' ? segment : `${current}/${segment}`;
      if (!this.entries.has(current)) {
        this.entries.set(current, { type: 'dir' });
      }
    }
  }

  addFile(path: string, content = ''): this {
    const normalized = this.normalize(path);
    this.ensureParents(normalized);
    this.entries.set(normalized, { type: 'file', content });
    return this;
  }

  addDir(path: string): this {
    const normalized = this.normalize(path);
    this.ensureParents(normalized);
    this.entries.set(normalized, { type: 'dir' });
    return this;
  }

  async exists(path: string): Promise<boolean> {
    return this.entries.has(this.normalize(path));
  }

  async read(path: string): Promise<string | undefined> {
    const entry = this.entries.get(this.normalize(path));
    if (!entry || entry.type !== 'file') return undefined;
    return entry.content ?? '';
  }

  async list(path: string): Promise<string[]> {
    const normalized = this.normalize(path);
    if (normalized !== '') {
      const entry = this.entries.get(normalized);
      if (!entry || entry.type !== 'dir') {
        throw new Error(`ENOTDIR: not a directory: ${path}`);
      }
    }
    const prefix = normalized === '' ? '' : `${normalized}/`;
    const names = new Set<string>();
    for (const key of this.entries.keys()) {
      if (key === normalized) continue;
      if (!key.startsWith(prefix)) continue;
      const rest = key.slice(prefix.length);
      if (rest.length === 0) continue;
      names.add(rest.split('/')[0]);
    }
    return [...names].sort();
  }
}
