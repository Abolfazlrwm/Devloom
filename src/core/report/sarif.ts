import type { AnalysisResult, Finding } from '../types';
import { DEVLOOM_VERSION } from './meta';

/**
 * SARIF 2.1.0 export.
 *
 * SARIF (Static Analysis Results Interchange Format) is the industry
 * standard for CI analysis output: GitHub Code Scanning, Azure DevOps,
 * SonarQube and others ingest it natively. Combined with the headless CLI,
 * it lets DEVLOOM findings show up in the GitHub Security tab of any repo
 * that runs the doctor in CI.
 *
 * Findings that point at a file become results with a physical location
 * (workspace-relative POSIX path, 1-based line). Findings without a file
 * (workspace-level verdicts such as "no lockfile" in an empty folder) are
 * omitted from SARIF: GitHub requires every result to carry a location,
 * and silently inventing one would misplace the alert. The CLI prints how
 * many findings were omitted so the loss is never silent.
 */

const SARIF_SCHEMA = 'https://json.schemastore.org/sarif-2.1.0.json';
const REPO_URL = 'https://github.com/Abolfazlrwm/Devloom';

/** SARIF level for a finding severity. info and hint collapse to "note". */
function levelOf(severity: Finding['severity']): 'error' | 'warning' | 'note' {
  if (severity === 'error') return 'error';
  if (severity === 'warning') return 'warning';
  return 'note';
}

/** One SARIF rule per distinct finding id, derived from the findings. */
function buildRules(findings: readonly Finding[]): Array<Record<string, unknown>> {
  const rules = new Map<string, Record<string, unknown>>();
  for (const finding of findings) {
    if (rules.has(finding.id)) continue;
    const rule: Record<string, unknown> = {
      id: finding.id,
      name: finding.id
        .replace(/^[a-z]+-/, '')
        .replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()),
      shortDescription: { text: finding.title },
      helpUri: `${REPO_URL}#what-it-checks`,
      defaultConfiguration: { level: levelOf(finding.severity) },
      properties: { category: finding.category, devloomSeverity: finding.severity },
    };
    if (finding.detail !== undefined) {
      rule.fullDescription = { text: finding.detail };
    }
    rules.set(finding.id, rule);
  }
  return [...rules.values()];
}

/** Counts findings that cannot be placed (no file path) and are skipped. */
export function countUnplaced(findings: readonly Finding[]): number {
  return findings.filter((finding) => finding.file === undefined || finding.file === '').length;
}

function buildResult(finding: Finding): Record<string, unknown> {
  const result: Record<string, unknown> = {
    ruleId: finding.id,
    level: levelOf(finding.severity),
    message: {
      text: finding.detail === undefined ? finding.title : `${finding.title} — ${finding.detail}`,
    },
    locations: [
      {
        physicalLocation: {
          artifactLocation: { uri: finding.file },
          region: { startLine: finding.line ?? 1 },
        },
      },
    ],
  };
  if (finding.fix?.text !== undefined) {
    result.partialFingerprints = { devloomFindingId: finding.id };
    result.properties = { fix: finding.fix.text, fixDescription: finding.fix.description };
  }
  return result;
}

/** One SARIF run for one analysis result: rules, placeable results, columnKind. */
function buildRun(result: AnalysisResult): Record<string, unknown> {
  const placeable = result.findings.filter(
    (finding) => finding.file !== undefined && finding.file !== '',
  );
  return {
    tool: {
      driver: {
        name: 'DEVLOOM',
        version: DEVLOOM_VERSION,
        informationUri: REPO_URL,
        rules: buildRules(placeable),
      },
    },
    results: placeable.map(buildResult),
    columnKind: 'utf16CodeUnits',
  };
}

/**
 * Builds a SARIF document from one run per analysis result — the natural
 * encoding for multi-root workspaces, where every folder has its own root
 * and its own relative paths. A single-folder result produces exactly one
 * run, so the CLI and single-root exports are byte-compatible.
 */
export function buildSarifReportForResults(results: readonly AnalysisResult[]): {
  sarif: string;
  unplaced: number;
} {
  const runs = results.map(buildRun);
  const unplaced = results.reduce((total, result) => total + countUnplaced(result.findings), 0);
  const report = {
    $schema: SARIF_SCHEMA,
    version: '2.1.0',
    runs,
  };
  return { sarif: `${JSON.stringify(report, null, 2)}\n`, unplaced };
}

/**
 * Builds a complete SARIF 2.1.0 document for an analysis result. Only
 * findings with a file path become results; `unplaced` reports how many
 * were skipped (surfaced by the CLI and the export command).
 */
export function buildSarifReport(result: AnalysisResult): {
  sarif: string;
  unplaced: number;
} {
  return buildSarifReportForResults([result]);
}
