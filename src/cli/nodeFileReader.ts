import { existsSync, promises as fsp } from 'node:fs';
import type { FileReader } from '../core/types';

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
}
