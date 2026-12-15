/**
 * Dependency-free unified diff over lines of text.
 *
 * Used by two consumers with the same expectations:
 * - the VS Code extension previews fixes in the native diff editor;
 * - the CLI and the Markdown report show "what would change" inline.
 *
 * This module is pure: it never touches the filesystem and never edits a
 * file. DEVLOOM is copy-only — a diff here is a suggestion to copy, never
 * an applied change.
 */

/** Options for `diffLines`. */
export interface DiffOptions {
  /** Path label used in the `---`/`+++` headers. Defaults to `file`. */
  label?: string;
  /** Unchanged lines around each hunk. Must be a non-negative integer. Defaults to 3. */
  context?: number;
}

/** Outcome of comparing two texts line by line. */
export interface DiffResult {
  /** True when `before` and `after` differ. */
  changed: boolean;
  /**
   * Unified-diff text with `---`/`+++` headers and hunks. Empty when the
   * inputs are identical.
   */
  text: string;
}

/**
 * One edit operation. `line` keeps its trailing `\n` when the source file
 * had one — matching GNU diff, where a missing final newline makes the last
 * line a different line than its newline-terminated twin.
 */
type Op = { type: 'same' | 'del' | 'add'; line: string };

/** Maximum cells in the LCS matrix before falling back to whole-block diff. */
const MAX_LCS_CELLS = 1_500_000;

/**
 * Split text into lines that keep their trailing newline, so a file that
 * does not end with `\n` produces a final line without one — exactly the
 * distinction GNU diff makes. An empty text has no lines at all.
 */
function splitLines(text: string): string[] {
  if (text === '') return [];
  const endsWithNewline = text.endsWith('\n');
  const raw = endsWithNewline ? text.slice(0, -1).split('\n') : text.split('\n');
  return raw.map((line, index) =>
    index === raw.length - 1 && !endsWithNewline ? line : `${line}\n`,
  );
}

/** Longest-common-subsequence edit script between two line arrays. */
function diffOps(a: string[], b: string[]): Op[] {
  const n = a.length;
  const m = b.length;
  if (n * m > MAX_LCS_CELLS) return fallbackOps(a, b);

  // lcs[i][j] = LCS length of a[i..] and b[j..].
  const table: Uint32Array[] = [];
  for (let i = 0; i <= n; i += 1) table.push(new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i][j] =
        a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }

  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ type: 'same', line: a[i] });
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      ops.push({ type: 'del', line: a[i] });
      i += 1;
    } else {
      ops.push({ type: 'add', line: b[j] });
      j += 1;
    }
  }
  while (i < n) {
    ops.push({ type: 'del', line: a[i] });
    i += 1;
  }
  while (j < m) {
    ops.push({ type: 'add', line: b[j] });
    j += 1;
  }
  return ops;
}

/**
 * Fallback for inputs too large for the LCS matrix: trim the common
 * prefix/suffix and emit one replace hunk for the middle. Coarser than LCS
 * but always correct about what changed.
 */
function fallbackOps(a: string[], b: string[]): Op[] {
  let start = 0;
  const maxStart = Math.min(a.length, b.length);
  while (start < maxStart && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  const ops: Op[] = a.slice(0, start).map((line) => ({ type: 'same' as const, line }));
  for (let i = start; i < endA; i += 1) ops.push({ type: 'del', line: a[i] });
  for (let j = start; j < endB; j += 1) ops.push({ type: 'add', line: b[j] });
  for (let i = endA; i < a.length; i += 1) ops.push({ type: 'same', line: a[i] });
  return ops;
}

interface Hunk {
  start: number;
  /** Exclusive end index into the ops list. */
  end: number;
}

/** Groups change positions into hunks with `context` lines of surroundings. */
function groupHunks(ops: Op[], context: number): Hunk[] {
  const changeIndexes: number[] = [];
  ops.forEach((op, index) => {
    if (op.type !== 'same') changeIndexes.push(index);
  });
  if (changeIndexes.length === 0) return [];

  const hunks: Hunk[] = [];
  let start = Math.max(0, changeIndexes[0] - context);
  let end = -1;
  let previous = changeIndexes[0];
  for (const index of changeIndexes) {
    const unchangedBetween = index - previous - 1;
    if (unchangedBetween > 2 * context && end >= 0) {
      hunks.push({ start, end });
      start = Math.max(0, index - context);
    }
    end = Math.min(ops.length, index + context + 1);
    previous = index;
  }
  hunks.push({ start, end });
  return hunks;
}

/**
 * Computes a unified diff between two texts. Identical inputs produce
 * `{ changed: false, text: '' }`.
 */
export function diffLines(before: string, after: string, options: DiffOptions = {}): DiffResult {
  const label = options.label ?? 'file';
  const context = options.context ?? 3;
  if (!Number.isInteger(context) || context < 0) {
    throw new RangeError('context must be a non-negative integer');
  }
  if (before === after) return { changed: false, text: '' };

  const aLines = splitLines(before);
  const bLines = splitLines(after);
  const ops = diffOps(aLines, bLines);
  const hunks = groupHunks(ops, context);

  const out: string[] = [`--- a/${label}`, `+++ b/${label}`];
  let delLine = 1;
  let addLine = 1;
  const hunkStarts = new Map<number, Hunk>();
  for (const hunk of hunks) hunkStarts.set(hunk.start, hunk);

  for (let index = 0; index < ops.length; index += 1) {
    const hunk = hunkStarts.get(index);
    if (hunk === undefined) {
      // Outside every hunk the lines are unchanged by construction.
      delLine += 1;
      addLine += 1;
      continue;
    }

    const slice = ops.slice(hunk.start, hunk.end);
    const delCount = slice.filter((op) => op.type !== 'add').length;
    const addCount = slice.filter((op) => op.type !== 'del').length;
    // GNU convention: a zero-count side points at the line *before* the
    // insertion point, so creating a file starts at `-0,0`.
    const delStart = delCount === 0 ? delLine - 1 : delLine;
    const addStart = addCount === 0 ? addLine - 1 : addLine;
    out.push(`@@ -${delStart},${delCount} +${addStart},${addCount} @@`);

    for (const op of slice) {
      const prefix = op.type === 'same' ? ' ' : op.type === 'del' ? '-' : '+';
      const hasNewline = op.line.endsWith('\n');
      out.push(prefix + (hasNewline ? op.line.slice(0, -1) : op.line));
      if (!hasNewline) out.push('\\ No newline at end of file');
      if (op.type !== 'add') delLine += 1;
      if (op.type !== 'del') addLine += 1;
    }

    index = hunk.end - 1; // the loop increment lands on the next op
  }

  return { changed: true, text: `${out.join('\n')}\n` };
}
