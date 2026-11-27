import { readTextFile } from '../fs/read';
import type { FileReader } from '../types';
import { parsePackageJson } from './packageJson';

/**
 * Collects npm scripts from the root package.json, if any.
 * Returns an empty record for non-Node projects.
 */
export async function collectScripts(
  files: string[],
  fs: FileReader,
  maxReadChars: number,
): Promise<Record<string, string>> {
  if (!files.includes('package.json')) return {};
  const text = await readTextFile(fs, 'package.json', { maxChars: maxReadChars });
  const parsed = text ? parsePackageJson(text) : undefined;
  return parsed?.scripts ?? {};
}
