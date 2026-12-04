import { computeHealthScore } from '../doctor/score';
import type {
  AnalysisResult,
  CheckResult,
  Detections,
  Finding,
  FolderSummary,
  ProjectContext,
  RcSummary,
} from '../types';

/**
 * Multi-root merge: turns the per-folder results of a multi-root workspace
 * into one aggregate verdict.
 *
 * The merge is purely presentational — it never re-runs checks and never
 * touches a filesystem. Every finding and check result keeps its folder
 * attribution (the `folder` field), so consumers can resolve `file` paths
 * against the right workspace folder. Findings stay folder-relative; only
 * the owning folder name travels with them.
 *
 * Merging a single result is the identity function: single-folder analyses
 * (and the headless CLI) keep byte-identical results with no folder fields,
 * so all existing behavior is preserved exactly.
 */

export function mergeAnalysisResults(
  parts: readonly AnalysisResult[],
  workspaceName: string,
): AnalysisResult {
  if (parts.length === 0) {
    throw new Error('mergeAnalysisResults needs at least one analysis result');
  }
  const first = parts[0]!;
  if (parts.length === 1) return first;

  const rc = mergeRc(parts);
  return {
    context: mergeContexts(parts, workspaceName),
    startedAt: minIso(parts.map((part) => part.startedAt)),
    finishedAt: maxIso(parts.map((part) => part.finishedAt)),
    findings: parts.flatMap((part) =>
      part.findings.map((finding) => annotate(finding, part.context.workspaceName)),
    ),
    checkResults: parts.flatMap((part) =>
      part.checkResults.map((check) => annotateCheck(check, part.context.workspaceName)),
    ),
    ...(rc !== undefined ? { rc } : {}),
    folders: parts.map(folderSummary),
  };
}

/** Attach the owning folder name to a finding (never overwrites one). */
function annotate(finding: Finding, folderName: string): Finding {
  return finding.folder !== undefined ? finding : { ...finding, folder: folderName };
}

/** Attach the owning folder name to a check result. */
function annotateCheck(check: CheckResult, folderName: string): CheckResult {
  return check.folder !== undefined ? check : { ...check, folder: folderName };
}

function folderSummary(part: AnalysisResult): FolderSummary {
  const failedChecks = part.checkResults.filter((check) => check.error !== undefined).length;
  return {
    name: part.context.workspaceName,
    root: part.context.root,
    trusted: part.context.trusted,
    filesScanned: part.context.files.length,
    truncated: part.context.truncated,
    findings: part.findings.length,
    failedChecks,
    health: computeHealthScore(part.findings, failedChecks),
  };
}

/**
 * Display-only context for the merged verdict. `root` keeps the first
 * folder's host path for host-anchoring; report builders render per-folder
 * information from `result.folders` instead of implying a single root.
 */
function mergeContexts(parts: readonly AnalysisResult[], workspaceName: string): ProjectContext {
  const first = parts[0]!;
  return {
    root: first.context.root,
    workspaceName,
    files: parts.flatMap((part) => part.context.files),
    truncated: parts.some((part) => part.context.truncated),
    config: first.context.config,
    detections: mergeDetections(parts),
    trusted: parts.every((part) => part.context.trusted),
  };
}

function mergeDetections(parts: readonly AnalysisResult[]): Detections {
  const languages = new Map<string, Detections['languages'][number]>();
  const packageManagers = new Map<string, Detections['packageManagers'][number]>();
  const frameworks = new Map<string, Detections['frameworks'][number]>();
  const scripts: Record<string, string> = {};
  const additionalEcosystems = new Set<string>();

  for (const part of parts) {
    const detections = part.context.detections;
    for (const language of detections.languages) {
      const existing = languages.get(language.id);
      if (existing === undefined) {
        languages.set(language.id, { ...language });
        continue;
      }
      existing.supported = existing.supported || language.supported;
      existing.evidence = unique([...existing.evidence, ...language.evidence]);
    }
    for (const manager of detections.packageManagers) {
      const existing = packageManagers.get(manager.id);
      if (existing === undefined) {
        packageManagers.set(manager.id, { ...manager });
        continue;
      }
      existing.lockfile = existing.lockfile ?? manager.lockfile;
      existing.evidence = unique([...existing.evidence, ...manager.evidence]);
    }
    for (const framework of detections.frameworks) {
      const existing = frameworks.get(framework.id);
      if (existing === undefined) {
        frameworks.set(framework.id, { ...framework });
        continue;
      }
      existing.evidence = unique([...existing.evidence, ...framework.evidence]);
    }
    for (const [name, command] of Object.entries(detections.scripts)) {
      // Identical script names in two folders stay unambiguous: the later
      // folder's entry gains a folder-name prefix.
      scripts[name in scripts ? `${part.context.workspaceName}/${name}` : name] = command;
    }
    for (const ecosystem of detections.additionalEcosystems) additionalEcosystems.add(ecosystem);
  }

  return {
    languages: [...languages.values()],
    packageManagers: [...packageManagers.values()],
    frameworks: [...frameworks.values()],
    scripts,
    additionalEcosystems: [...additionalEcosystems],
  };
}

function mergeRc(parts: readonly AnalysisResult[]): RcSummary | undefined {
  const applied = parts.filter((part) => part.rc !== undefined);
  if (applied.length === 0) return undefined;
  return applied.reduce<RcSummary>(
    (total, part) => ({
      rules: total.rules + (part.rc?.rules ?? 0),
      ignore: total.ignore + (part.rc?.ignore ?? 0),
      overridden: total.overridden + (part.rc?.overridden ?? 0),
      suppressed: total.suppressed + (part.rc?.suppressed ?? 0),
    }),
    { rules: 0, ignore: 0, overridden: 0, suppressed: 0 },
  );
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

/** ISO 8601 timestamps from the same clock compare correctly as strings. */
function minIso(values: readonly string[]): string {
  return values.reduce((min, value) => (value < min ? value : min));
}

function maxIso(values: readonly string[]): string {
  return values.reduce((max, value) => (value > max ? value : max));
}
