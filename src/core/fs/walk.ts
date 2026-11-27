import type { FileReader } from '../types';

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
 * Breadth-first walk of the workspace through the `FileReader` abstraction.
 *
 * A path is classified as a directory when `list` resolves for it and as a
 * file when `list` rejects (`ENOTDIR` semantics). Unreadable directories are
 * skipped silently so a single permission problem never aborts the analysis.
 */
export async function walkFiles(fs: FileReader, options: WalkOptions): Promise<WalkResult> {
  const files: string[] = [];
  let truncated = false;
  const queue: string[] = [''];
  const excluded = new Set(options.excluded);

  while (queue.length > 0) {
    options.signal?.throwIfAborted();
    const dir = queue.shift();
    if (dir === undefined) break;

    let entries: string[];
    try {
      entries = await fs.list(dir);
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (excluded.has(entry)) continue;
      const child = dir === '' ? entry : `${dir}/${entry}`;

      let isDirectory: boolean;
      try {
        await fs.list(child);
        isDirectory = true;
      } catch {
        isDirectory = false;
      }

      if (isDirectory) {
        queue.push(child);
      } else {
        if (files.length >= options.maxFiles) {
          truncated = true;
          return { files, truncated };
        }
        files.push(child);
      }
    }
  }

  return { files, truncated };
}
