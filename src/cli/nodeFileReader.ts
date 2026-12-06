import { existsSync, promises as fsp } from 'node:fs';
import type { DirectoryEntry, FileReader } from '../core/types';

/**
 * `FileReader` implementation for the headless CLI, mirroring the
 * documented core semantics: `read` never rejects (undefined for missing
 * files or directories), `list` rejects for non-directories, `exists`
 * resolves for both files and directories. All paths are workspace-relative
 * POSIX; the CLI resolves them against the analysis root.
 */
export class NodeFileReader implements FileReader {
  constructor(private readonly root: string) {}

  private resolve(path: string): string {
    const normalized = path.replace(/\/+/g, '/').replace(/^\//, '').replace(/\/$/, '');
    return normalized === '' ? this.root : `${this.root}/${normalized}`;
  }

  async exists(path: string): Promise<boolean> {
    return existsSync(this.resolve(path));
  }

  async read(path: string): Promise<string | undefined> {
    try {
      const stat = await fsp.stat(this.resolve(path));
      if (!stat.isFile()) return undefined;
      return await fsp.readFile(this.resolve(path), 'utf8');
    } catch {
      return undefined;
    }
  }

  async list(path: string): Promise<string[]> {
    const entries = await fsp.readdir(this.resolve(path), { withFileTypes: true });
    return entries.map((entry) => entry.name).sort();
  }

  /**
   * Typed listing from a single `readdir`. Symbolic links (and Windows
   * junctions, which Node reports as links) are resolved with one `stat`
   * so the walker knows whether the target is a file or a directory;
   * dangling links come back as `other`.
   */
  async listEntries(path: string): Promise<DirectoryEntry[]> {
    const dir = this.resolve(path);
    const dirents = await fsp.readdir(dir, { withFileTypes: true });
    dirents.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    const entries: DirectoryEntry[] = [];
    for (const dirent of dirents) {
      if (dirent.isSymbolicLink()) {
        const target = await fsp.stat(`${dir}/${dirent.name}`).catch(() => undefined);
        const type = target?.isDirectory() ? 'directory' : target?.isFile() ? 'file' : 'other';
        entries.push({ name: dirent.name, type, symlink: true });
        continue;
      }
      const type = dirent.isDirectory() ? 'directory' : dirent.isFile() ? 'file' : 'other';
      entries.push({ name: dirent.name, type, symlink: false });
    }
    return entries;
  }
}
