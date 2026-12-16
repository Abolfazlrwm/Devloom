import type { Finding } from '../types';

/**
 * Baselines: adopt the doctor on an existing codebase without first fixing
 * every pre-existing finding.
 *
 * A baseline is simply a JSON report produced earlier by DEVLOOM
 * (`--format json`). Findings whose fingerprint appears in the baseline are
 * "known"; only the others are "new", and only new findings decide the CI
 * verdict. Reports themselves still list every finding — a baseline changes
 * what fails the build, never what is shown.
 *
 * Fingerprints deliberately ignore line numbers (they shift on unrelated
 * edits) and every free-text field except the title, which for DEVLOOM
 * findings names the concrete subject (file, service, key, ...).
 */

/** Fields a fingerprint is built from; a subset of `Finding`. */
export type FingerprintSource = Pick<Finding, 'id' | 'title' | 'file' | 'folder'>;

/** Stable identity of a finding across runs. */
export function fingerprintFinding(finding: FingerprintSource): string {
  return [finding.id, finding.folder ?? '', finding.file ?? '', finding.title].join('\u0000');
}

export interface Baseline {
  /** Multiset of fingerprints: identical findings are counted, not merged. */
  counts: Map<string, number>;
  /** Number of findings recorded in the baseline. */
  total: number;
}

export type ParsedBaseline = { baseline: Baseline } | { error: string };

function isFingerprintSource(value: unknown): value is FingerprintSource {
  if (value === null || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  const optionalString = (key: string): boolean =>
    candidate[key] === undefined || typeof candidate[key] === 'string';
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.title === 'string' &&
    optionalString('file') &&
    optionalString('folder')
  );
}

/**
 * Parses a DEVLOOM JSON report into a baseline. Never throws: malformed
 * input yields an `error` the CLI reports as a usage error (exit 2), so a
 * broken baseline can never silently turn into "everything is known".
 */
export function parseBaseline(text: string): ParsedBaseline {
  let data: unknown;
  try {
    // A report redirected by some Windows shells starts with a UTF-8 BOM.
    data = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    return { error: 'the baseline is not valid JSON' };
  }
  if (data === null || typeof data !== 'object') {
    return { error: 'the baseline is not a DEVLOOM JSON report' };
  }
  const report = data as { generator?: unknown; findings?: unknown };
  if (report.generator !== 'devloom' || !Array.isArray(report.findings)) {
    return {
      error: 'the baseline is not a DEVLOOM JSON report (create one with --format json)',
    };
  }
  const counts = new Map<string, number>();
  for (const [index, entry] of report.findings.entries()) {
    if (!isFingerprintSource(entry)) {
      return { error: `baseline finding #${index + 1} is missing its id or title` };
    }
    const key = fingerprintFinding(entry);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return { baseline: { counts, total: report.findings.length } };
}

export interface BaselineComparison {
  /** Findings not covered by the baseline, in their original order. */
  newFindings: Finding[];
  /** Zero-based positions in the full report. Duplicate rows keep separate indexes. */
  newIndexes: number[];
  /** Number of current findings matched by the baseline. */
  known: number;
  /** Baseline entries with no current match — problems fixed since. */
  resolved: number;
}

/**
 * Splits current findings into new vs. known. Matching consumes baseline
 * entries one by one, so if the baseline holds one instance of a finding
 * and the current run has two, exactly one of them is new.
 */
export function compareWithBaseline(
  findings: readonly Finding[],
  baseline: Baseline,
): BaselineComparison {
  const remaining = new Map(baseline.counts);
  const newFindings: Finding[] = [];
  const newIndexes: number[] = [];
  let known = 0;
  for (const [index, finding] of findings.entries()) {
    const key = fingerprintFinding(finding);
    const available = remaining.get(key) ?? 0;
    if (available > 0) {
      remaining.set(key, available - 1);
      known += 1;
    } else {
      newFindings.push(finding);
      newIndexes.push(index);
    }
  }
  let resolved = 0;
  for (const count of remaining.values()) resolved += count;
  return { newFindings, newIndexes, known, resolved };
}
