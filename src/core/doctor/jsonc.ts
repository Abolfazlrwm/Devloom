/**
 * Tolerant JSONC (JSON with comments) parser used for tsconfig-style files.
 *
 * Handles `//` and block comments plus trailing commas, which are both
 * legal in tsconfig.json but not in plain JSON. Returns `undefined` when the
 * text still fails to parse.
 */

interface JsoncResult {
  value?: unknown;
  error?: string;
}

/** Strips comments outside of string literals. */
function stripComments(text: string): string {
  let out = '';
  let i = 0;
  let inString = false;
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (inString) {
      out += ch;
      if (ch === '\\') {
        out += next ?? '';
        i += 2;
        continue;
      }
      if (ch === '"') inString = false;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

/** Removes trailing commas that precede a closing bracket or brace. */
function stripTrailingCommas(text: string): string {
  return text.replace(/,(\s*[}\]])/g, '$1');
}

export function parseJsonc(text: string): JsoncResult {
  try {
    return { value: JSON.parse(stripTrailingCommas(stripComments(text))) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}
