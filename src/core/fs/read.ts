import type { FileReader } from '../types';

export interface ReadLimits {
  /** Files longer than this many characters are skipped. */
  maxChars: number;
}

/**
 * Reads a UTF-8 text file through the `FileReader` abstraction, guarding
 * against oversized and binary files.
 *
 * Resolves `undefined` when the file is missing, larger than `maxChars`,
 * or contains NUL bytes (treated as binary). Never rejects.
 */
export async function readTextFile(
  fs: FileReader,
  path: string,
  limits: ReadLimits,
  signal?: AbortSignal,
): Promise<string | undefined> {
  signal?.throwIfAborted();
  const text = await fs.read(path);
  if (text === undefined) return undefined;
  if (text.length > limits.maxChars) return undefined;
  if (text.includes('\u0000')) return undefined;
  return text;
}
