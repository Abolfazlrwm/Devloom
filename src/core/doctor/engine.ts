import {
  SEVERITY_ORDER,
  type Check,
  type CheckResult,
  type Finding,
  type FileReader,
  type ProjectContext,
} from '../types';

export interface DoctorRunOptions {
  signal?: AbortSignal;
  onProgress?: (message: string, increment?: number) => void;
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return error instanceof Error && error.name === 'AbortError';
}

/**
 * Runs every check against the project context, isolating failures so one
 * broken check never kills the whole analysis. Aborts propagate: when the
 * signal fires, the run rejects instead of producing partial results.
 */
export async function runDoctor(
  ctx: ProjectContext,
  fs: FileReader,
  checks: readonly Check[],
  options: DoctorRunOptions = {},
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  const total = checks.length;

  for (const check of checks) {
    options.signal?.throwIfAborted();
    const index = results.length + 1;
    options.onProgress?.(`Running check ${check.id} (${index}/${total})`);

    const startedAt = Date.now();
    try {
      const findings = await check.run(ctx, fs, options.signal);
      results.push({ checkId: check.id, findings, durationMs: Date.now() - startedAt });
    } catch (error) {
      if (isAbortError(error, options.signal)) throw error;
      results.push({
        checkId: check.id,
        findings: [],
        durationMs: Date.now() - startedAt,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return results;
}

/**
 * Flattens check results into a deduplicated, severity-sorted finding list.
 * Deduplication key: finding id + file + line + title.
 */
export function collectFindings(results: readonly CheckResult[]): Finding[] {
  const seen = new Set<string>();
  const findings: Finding[] = [];
  for (const result of results) {
    for (const finding of result.findings) {
      const key = [finding.id, finding.file ?? '', finding.line ?? '', finding.title].join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push(finding);
    }
  }
  return findings.sort((a, b) => {
    const bySeverity = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (bySeverity !== 0) return bySeverity;
    if (a.file !== undefined && b.file !== undefined && a.file !== b.file)
      return a.file < b.file ? -1 : 1;
    return a.title < b.title ? -1 : a.title > b.title ? 1 : 0;
  });
}
