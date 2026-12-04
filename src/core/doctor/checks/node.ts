import { readTextFile } from '../../fs/read';
import { parseJsonc } from '../jsonc';
import type { Check, Finding } from '../../types';

/**
 * Node package integrity: the entry points package.json promises must exist
 * on disk. A missing main/exports/bin/types target fails at import time —
 * often only for consumers, in production builds, or after a refactor.
 */

const EXTENSION_CANDIDATES = ['.js', '.cjs', '.mjs', '.json', '.d.ts'];

function lineOf(content: string, needle: string): number | undefined {
  const idx = content.indexOf(needle);
  if (idx < 0) return undefined;
  let line = 1;
  for (let i = 0; i < idx; i += 1) {
    if (content.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

/** Flattens an exports-like structure into every string path it mentions. */
function collectPaths(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectPaths(item, out);
  } else if (value !== null && typeof value === 'object') {
    for (const item of Object.values(value as Record<string, unknown>)) {
      collectPaths(item, out);
    }
  }
  return out;
}

export const nodeChecks: readonly Check[] = [
  {
    id: 'node.entry-missing',
    run: async (ctx, fs) => {
      if (!ctx.files.includes('package.json')) return [];
      const raw = await readTextFile(fs, 'package.json', { maxChars: ctx.config.maxReadChars });
      if (raw === undefined) return [];
      const { value } = parseJsonc(raw);
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return [];
      const manifest = value as Record<string, unknown>;

      const missing: Array<{ field: string; path: string }> = [];
      const verify = async (field: string, target: unknown): Promise<void> => {
        if (typeof target !== 'string' || target === '' || target.includes('*')) return;
        const path = target.replace(/^\.\//, '').split(/[?#]/)[0];
        if (path === '') return;
        const candidates = [
          path,
          ...EXTENSION_CANDIDATES.map((ext) => path + ext),
          `${path}/index.js`,
        ];
        for (const candidate of candidates) {
          if (await fs.exists(candidate)) return;
        }
        missing.push({ field, path: target });
      };

      if (typeof manifest.main === 'string') await verify('main', manifest.main);
      if (typeof manifest.types === 'string') await verify('types', manifest.types);
      if (typeof manifest.typings === 'string') await verify('typings', manifest.typings);
      const bin = manifest.bin;
      if (typeof bin === 'string') {
        await verify('bin', bin);
      } else if (bin !== null && typeof bin === 'object' && !Array.isArray(bin)) {
        for (const target of Object.values(bin as Record<string, unknown>)) {
          await verify('bin', target);
        }
      }
      for (const target of collectPaths(manifest.exports)) {
        await verify('exports', target);
      }

      if (missing.length === 0) return [];
      const first = missing[0];
      const list = missing.map((m) => `"${m.field}": "${m.path}"`).join(', ');
      const finding: Finding = {
        id: 'node.entry-missing',
        severity: 'warning',
        category: 'dependencies',
        title: `package.json points at ${
          missing.length === 1 ? 'a missing file' : `${missing.length} missing files`
        }`,
        detail: `${list} — ${
          missing.length === 1 ? 'this path does not' : 'these paths do not'
        } exist in the workspace. Entry points are resolved at require/import time, so consumers and production builds crash with MODULE_NOT_FOUND instead of a clean error.`,
        file: 'package.json',
        line: lineOf(raw, `"${first.field}"`) ?? 1,
        fix: {
          description: 'Build the project, or correct the entry paths in package.json.',
          text: 'npm run build   # or fix the paths to point at files that exist',
        },
      };
      return [finding];
    },
  },
];
