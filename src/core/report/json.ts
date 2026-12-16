import type { AnalysisResult, FixPreview, Severity } from '../types';
import { computeHealthScore } from '../doctor/score';
import type { BaselineComparison } from './baseline';
import { DEVLOOM_VERSION } from './meta';

interface JsonReport {
  generator: 'devloom';
  version: string;
  generatedAt: string;
  workspace: {
    name: string;
    root: string;
    trusted: boolean;
    filesScanned: number;
    truncated: boolean;
    /** Present only for merged multi-root analyses. */
    folders?: Array<{
      name: string;
      root: string;
      trusted: boolean;
      filesScanned: number;
      truncated: boolean;
      findings: number;
      failedChecks: number;
      health: { score: number; grade: string; label: string };
    }>;
  };
  detections: {
    languages: Array<{ id: string; name: string; supported: boolean; evidence: string[] }>;
    packageManagers: Array<{
      id: string;
      name: string;
      ecosystem: string;
      lockfile?: string;
      evidence: string[];
    }>;
    frameworks: Array<{ id: string; name: string; evidence: string[] }>;
    scripts: Record<string, string>;
    additionalEcosystems: string[];
  };
  summary: {
    total: number;
    bySeverity: Record<Severity, number>;
    health: { score: number; grade: string; label: string };
    /** Supplied only for --baseline. Indexes refer to the unchanged findings array. */
    baseline?: {
      new: number;
      known: number;
      resolved: number;
      newIndexes: number[];
    };
    configuration?: {
      file: string;
      rules: number;
      ignore: number;
      overridden: number;
      suppressed: number;
    };
  };
  findings: Array<{
    id: string;
    severity: Severity;
    category: string;
    title: string;
    detail?: string;
    file?: string;
    line?: number;
    /** Owning workspace folder name, multi-root merges only. */
    folder?: string;
    fix?: { description: string; text?: string; preview?: FixPreview };
  }>;
  checks: Array<{
    id: string;
    findings: number;
    durationMs: number;
    error?: string;
    folder?: string;
  }>;
}

/**
 * Builds the JSON report for an analysis result.
 *
 * All file paths are workspace-relative with forward slashes, and `.env`
 * values never appear anywhere in the output (only key names do).
 */
export function buildJsonReport(result: AnalysisResult, comparison?: BaselineComparison): string {
  const bySeverity: Record<Severity, number> = { error: 0, warning: 0, info: 0, hint: 0 };
  for (const finding of result.findings) bySeverity[finding.severity] += 1;

  const { context } = result;
  const report: JsonReport = {
    generator: 'devloom',
    version: DEVLOOM_VERSION,
    generatedAt: result.finishedAt,
    workspace: {
      name: context.workspaceName,
      root: context.root,
      trusted: context.trusted,
      filesScanned: context.files.length,
      truncated: context.truncated,
      ...(result.folders === undefined ? {} : { folders: result.folders }),
    },
    detections: {
      languages: context.detections.languages,
      packageManagers: context.detections.packageManagers,
      frameworks: context.detections.frameworks,
      scripts: context.detections.scripts,
      additionalEcosystems: context.detections.additionalEcosystems,
    },
    summary: {
      total: result.findings.length,
      bySeverity,
      health: computeHealthScore(
        result.findings,
        result.checkResults.filter((check) => check.error !== undefined).length,
      ),
      ...(result.rc === undefined
        ? {}
        : { configuration: { file: '.devloomrc.json', ...result.rc } }),
    },
    findings: result.findings,
    checks: result.checkResults.map((check) => ({
      id: check.checkId,
      findings: check.findings.length,
      durationMs: check.durationMs,
      ...(check.error === undefined ? {} : { error: check.error }),
      ...(check.folder === undefined ? {} : { folder: check.folder }),
    })),
  };
  if (comparison !== undefined) {
    report.summary.baseline = {
      new: comparison.newFindings.length,
      known: comparison.known,
      resolved: comparison.resolved,
      newIndexes: comparison.newIndexes,
    };
  }
  return `${JSON.stringify(report, null, 2)}\n`;
}
