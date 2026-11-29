/**
 * Simplified .gitignore pattern matching.
 *
 * DEVLOOM never shells out to git, so this module reimplements the subset of
 * gitignore semantics that matters for hygiene checks: trailing-slash
 * directory patterns, leading-slash anchoring, `*` wildcards within one path
 * segment, `**` across segments and `!` negation (last match wins). Escaped
 * patterns and character classes are intentionally out of scope; the checks
 * only inspect the plain-text conventions virtually every project uses.
 */

export interface GitignorePattern {
  /** Raw line after trimming (including a leading `!` when negated). */
  raw: string;
  negated: boolean;
  /** Anchored patterns (leading `/` or an inner `/`) match from the root only. */
  anchored: boolean;
  /** True for patterns ending in `/` (directories only). */
  directoryOnly: boolean;
  regex: RegExp;
}

type CandidateKind = 'full' | 'dir' | 'base';

interface Candidate {
  /** Full path of this candidate (the whole path or a directory prefix). */
  value: string;
  /** Path segment the candidate represents (basename for files). */
  name: string;
  kind: CandidateKind;
}

/** Parses .gitignore content into patterns; comments and blanks are dropped. */
export function parseGitignore(content: string): GitignorePattern[] {
  const patterns: GitignorePattern[] = [];
  for (const rawLine of content.split(/\r?\n/)) {
    let line = rawLine.trim();
    const hash = line.indexOf('#');
    if (hash >= 0) line = line.slice(0, hash).trim();
    if (line === '') continue;
    const pattern = compile(line);
    if (pattern !== undefined) patterns.push(pattern);
  }
  return patterns;
}

function compile(raw: string): GitignorePattern | undefined {
  const negated = raw.startsWith('!');
  let body = negated ? raw.slice(1) : raw;
  if (body === '' || body === '/') return undefined;

  const directoryOnly = body.endsWith('/');
  const withoutTrailing = body.replace(/\/+$/, '');
  const anchored = withoutTrailing.startsWith('/') || withoutTrailing.includes('/');
  body = withoutTrailing.replace(/^\/+/, '');
  if (body === '') return undefined;

  return {
    raw,
    negated,
    anchored,
    directoryOnly,
    regex: new RegExp(`^(?:${translate(body)})$`),
  };
}

/**
 * Translates a gitignore body into a regex source. `**` collapses to
 * "zero or more intermediate segments" (keeping the separators around it),
 * `*` stays inside one segment. A trailing `**` matches everything below
 * the prefix, files included (`generated/**` catches `generated/src/x.py`).
 */
function translate(body: string): string {
  const segments = body.split('/');
  let source = '';
  for (let i = 0; i < segments.length; i += 1) {
    const segment = segments[i];
    // A separator is needed before every segment except one that follows
    // `**` (the star group already ends each matched segment with `/`).
    if (i > 0 && segments[i - 1] !== '**') source += '/';
    if (segment === '**') {
      source += i === segments.length - 1 ? '.*' : '(?:[^/]+/)*';
    } else {
      source += escapeSegment(segment);
    }
  }
  // A lone `**` matches everything.
  if (source === '(?:[^/]+/)*' || source === '') source = '.*';
  return source;
}

function escapeSegment(segment: string): string {
  return segment
    .replace(/[.+^${}()|[\]\\?*]/g, (ch) => (ch === '*' ? '\u0000' : `\\${ch}`))
    .replace(/\u0000/g, '[^/]*');
}

function candidatesOf(path: string): Candidate[] {
  const segments = path.split('/');
  const basename = segments[segments.length - 1];
  const candidates: Candidate[] = [{ value: path, name: basename, kind: 'full' }];
  for (let i = 1; i < segments.length; i += 1) {
    candidates.push({
      value: segments.slice(0, i).join('/'),
      name: segments[i - 1],
      kind: 'dir',
    });
  }
  if (segments.length > 1) candidates.push({ value: basename, name: basename, kind: 'base' });
  return candidates;
}

/**
 * True when `path` is ignored by the parsed patterns, honouring the last
 * matching pattern (git semantics). `path` is workspace-relative with
 * forward slashes.
 */
export function isGitIgnored(patterns: readonly GitignorePattern[], path: string): boolean {
  const candidates = candidatesOf(path);
  let ignored = false;
  for (const pattern of patterns) {
    for (const candidate of candidates) {
      if (pattern.directoryOnly && candidate.kind !== 'dir') continue;
      if (pattern.anchored && candidate.kind === 'base') continue;
      // Anchored patterns match whole paths from the root; unanchored
      // patterns match a single path segment at any depth.
      const probe = pattern.anchored ? candidate.value : candidate.name;
      if (!pattern.regex.test(probe)) continue;
      ignored = !pattern.negated;
      break;
    }
  }
  return ignored;
}
