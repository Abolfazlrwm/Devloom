import type { DirectoryEntry, FileReader } from '../types';

export interface WalkOptions {
  /** Directory names skipped at every level. */
  excluded: string[];
  /** Maximum number of files collected before the walk stops. */
  maxFiles: number;
  signal?: AbortSignal;
}

export interface WalkResult {
  /** Workspace-relative file paths with forward slashes, sorted by walk order. */
  files: string[];
  /** True when `maxFiles` was reached and the walk stopped early. */
  truncated: boolean;
}

/**
 * Lists a directory with entry types.
 *
 * Uses `FileReader.listEntries` when the reader provides it (one call per
 * directory). Otherwise falls back to the original contract: an entry is a
 * directory when `list` resolves for it and a file when `list` rejects
 * (`ENOTDIR` semantics) — one extra call per entry, and no symlink
 * information.
 */
async function listTyped(fs: FileReader, dir: string): Promise<DirectoryEntry[]> {
  if (fs.listEntries !== undefined) return fs.listEntries(dir);
  const names = await fs.list(dir);
  const entries: DirectoryEntry[] = [];
  for (const name of names) {
    const child = dir === '' ? name : `${dir}/${name}`;
    let type: DirectoryEntry['type'];
    try {
      await fs.list(child);
      type = 'directory';
    } catch {
      type = 'file';
    }
    entries.push({ name, type, symlink: false });
  }
  return entries;
}

/**
 * Breadth-first walk of the workspace through the `FileReader` abstraction.
 *
 * Unreadable directories are skipped silently so a single permission
 * problem never aborts the analysis. Symbolic links to directories are
 * never followed: they can form loops (`a/b -> ..`) or point outside the
 * workspace (`vendor -> /`), and a read-only doctor must stay inside the
 * folder it was asked to analyze. Symbolic links to files are kept — a
 * symlinked `.env` is a common, legitimate setup.
 */
export async function walkFiles(fs: FileReader, options: WalkOptions): Promise<WalkResult> {
  const files: string[] = [];
  const queue: string[] = [''];
  const excluded = new Set(options.excluded);

  // Index-based queue: Array#shift is O(n) and dominated large walks.
  for (let head = 0; head < queue.length; head += 1) {
    options.signal?.throwIfAborted();
    const dir = queue[head];

    let entries: DirectoryEntry[];
    try {
      entries = await listTyped(fs, dir);
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (excluded.has(entry.name)) continue;
      const child = dir === '' ? entry.name : `${dir}/${entry.name}`;

      if (entry.type === 'directory') {
        if (!entry.symlink) queue.push(child);
        continue;
      }
      if (entry.type !== 'file') continue;
      if (files.length >= options.maxFiles) {
        return { files, truncated: true };
      }
      files.push(child);
    }
  }

  return { files, truncated: false };
}
