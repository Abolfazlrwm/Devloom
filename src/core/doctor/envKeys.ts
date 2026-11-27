/**
 * Parsing helpers for .env-style files.
 *
 * SECURITY: these helpers intentionally extract KEY NAMES only. Values are
 * discarded immediately and must never appear in findings, reports or logs.
 */

/** Extracts unique variable names from .env content. Values are discarded. */
export function parseEnvKeyNames(content: string): string[] {
  const keys: string[] = [];
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) continue;
    const withoutExport = line.startsWith('export ')
      ? line.slice('export '.length).trim()
      : line;
    const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(withoutExport);
    if (match && !keys.includes(match[1])) {
      keys.push(match[1]);
    }
  }
  return keys;
}

/** True when a .gitignore content ignores the .env file itself. */
export function gitignoreCoversEnv(content: string): boolean {
  for (const rawLine of content.split(/\r?\n/)) {
    let line = rawLine.trim();
    const hash = line.indexOf('#');
    if (hash >= 0) line = line.slice(0, hash).trim();
    if (line === '') continue;
    const normalized = line.replace(/^\/+/, '').replace(/\/+$/, '');
    if (normalized === '.env' || line === '*.env' || line === '**/.env') {
      return true;
    }
  }
  return false;
}
