/**
 * Shared helper for building "after" content of ignore-file fixes.
 *
 * These strings exist only for copy-only diff previews: DEVLOOM renders
 * before/after, the user decides what to copy. Nothing is ever written.
 */

/**
 * Normalizes `raw` to end with exactly one newline, then appends a labelled
 * comment block. Used when a finding suggests adding lines to `.gitignore`.
 */
export function appendIgnoreBlock(raw: string, comment: string, block: string): string {
  const base = raw.endsWith('\n') || raw === '' ? raw : `${raw}\n`;
  return `${base}\n# ${comment}\n${block}`;
}

/**
 * Appends missing `KEY=` lines to env template content. Only key names are
 * ever written — values from .env files never enter a finding, preview or
 * fix text.
 */
export function appendEnvKeys(raw: string, keys: string[]): string {
  const base = raw.endsWith('\n') || raw === '' ? raw : `${raw}\n`;
  if (keys.length === 0) return base;
  return `${base}\n# DEVLOOM: keys present in .env but missing here\n${keys
    .map((key) => `${key}=`)
    .join('\n')}\n`;
}
