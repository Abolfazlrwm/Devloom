import { basename, resolve } from 'node:path';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { analyzeWorkspace } from '../core/analyzer/analyze';
import {
  compareWithBaseline,
  parseBaseline,
  type Baseline,
  type BaselineComparison,
} from '../core/report/baseline';
import { buildHtmlReport } from '../core/report/html';
import { buildJsonReport } from '../core/report/json';
import { buildMarkdownReport } from '../core/report/markdown';
import { buildOverviewMarkdown } from '../core/report/overview';
import { buildSarifReport } from '../core/report/sarif';
import { computeHealthScore } from '../core/doctor/score';
import { DEVLOOM_VERSION } from '../core/report/meta';
import type { AnalysisResult, Finding, Severity } from '../core/types';
import { NodeFileReader } from './nodeFileReader';

/**
 * DEVLOOM headless CLI — the same doctor, outside VS Code.
 *
 * Runs the read-only analysis against a folder and prints or writes the
 * report. Built for CI: deterministic output, no editor required, and an
 * exit code that reflects the verdict so pipelines can fail on findings.
 *
 *   node dist/cli.js analyze . --format sarif --output devloom.sarif
 *   node dist/cli.js analyze ./my-app --format markdown --fail-on warning
 *   node dist/cli.js analyze . --baseline devloom-baseline.json   # fail on new findings only
 *
 * Exit codes: 0 = below the failure threshold, 1 = findings at/above the
 * threshold, 2 = usage error or crash.
 */

export type ReportFormat = 'markdown' | 'json' | 'sarif' | 'overview' | 'html';
export type FailOn = Severity | 'none';

const FORMATS: readonly ReportFormat[] = ['markdown', 'json', 'sarif', 'overview', 'html'];
const SEVERITIES: readonly Severity[] = ['error', 'warning', 'info', 'hint'];

export interface CliOptions {
  command: 'analyze' | 'help' | 'version';
  path: string;
  format: ReportFormat;
  output?: string;
  failOn: FailOn;
  /** Path of an earlier JSON report; only findings missing from it fail the run. */
  baseline?: string;
  maxFiles?: number;
  maxReadChars?: number;
}

export interface ParsedCli {
  options?: CliOptions;
  error?: string;
}

/** Minimal argument parser; keeps the CLI dependency-free. */
export function parseArgs(argv: readonly string[]): ParsedCli {
  const options: CliOptions = {
    command: 'analyze',
    path: '.',
    format: 'markdown',
    failOn: 'error',
  };

  let positional = 0;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];

    if (arg === 'help' || arg === '--help' || arg === '-h') {
      options.command = 'help';
      return { options };
    }
    if (arg === '--version' || arg === '-v') {
      options.command = 'version';
      return { options };
    }
    if (arg === 'analyze') continue; // the default (and only) command
    if (arg === '--format' || arg === '-f') {
      if (next === undefined || !FORMATS.includes(next as ReportFormat)) {
        return { error: `--format must be one of: ${FORMATS.join(', ')}` };
      }
      options.format = next as ReportFormat;
      i += 1;
      continue;
    }
    if (arg === '--output' || arg === '-o') {
      if (!next || next.startsWith('-')) {
        return { error: '--output needs a file path' };
      }
      options.output = next;
      i += 1;
      continue;
    }
    if (arg === '--baseline' || arg === '-b') {
      if (!next || next.startsWith('-')) {
        return { error: '--baseline needs the path of a DEVLOOM JSON report' };
      }
      options.baseline = next;
      i += 1;
      continue;
    }
    if (arg === '--fail-on') {
      const value = next === undefined ? '' : (next as FailOn);
      if (value !== 'none' && !SEVERITIES.includes(value as Severity)) {
        return { error: `--fail-on must be one of: ${SEVERITIES.join(', ')}, none` };
      }
      options.failOn = value as FailOn;
      i += 1;
      continue;
    }
    if (arg === '--max-files') {
      const value = next === undefined ? Number.NaN : Number(next);
      if (!Number.isInteger(value) || value <= 0) {
        return { error: '--max-files needs a positive integer' };
      }
      options.maxFiles = value;
      i += 1;
      continue;
    }
    if (arg === '--max-read-chars') {
      const value = next === undefined ? Number.NaN : Number(next);
      if (!Number.isInteger(value) || value <= 0) {
        return { error: '--max-read-chars needs a positive integer' };
      }
      options.maxReadChars = value;
      i += 1;
      continue;
    }
    if (arg.startsWith('--')) {
      return { error: `unknown option: ${arg}` };
    }
    if (positional > 0) {
      return { error: `unexpected extra path: ${arg}` };
    }
    positional += 1;
    options.path = arg;
  }

  return { options };
}

/** Exit code for a verdict given the --fail-on threshold. */
export function computeExitCode(findings: readonly Finding[], failOn: FailOn): 0 | 1 {
  if (failOn === 'none') return 0;
  const threshold = SEVERITIES.indexOf(failOn as Severity);
  return findings.some((finding) => SEVERITIES.indexOf(finding.severity) <= threshold) ? 1 : 0;
}

function usage(): string {
  return [
    'DEVLOOM — Workspace Doctor (headless)',
    '',
    'Usage:',
    '  node dist/cli.js analyze [path] [options]',
    '',
    'Options:',
    '  --format, -f <markdown|json|sarif|overview|html>   Report format (default: markdown)',
    '  --output, -o <file>                           Write the report to a file instead of stdout',
    '  --fail-on <error|warning|info|hint|none>      Exit 1 when findings at/above this severity exist (default: error)',
    '  --baseline, -b <report.json>                  Only findings missing from this earlier JSON report count toward --fail-on',
    '  --max-files <n>                               Override the scan file limit',
    '  --max-read-chars <n>                          Override the per-file read limit',
    '  --help, -h                                    Show this help',
    '  --version, -v                                 Print the version',
    '',
    'Exit codes: 0 clean · 1 findings at/above the threshold · 2 usage error or crash.',
    'Read-only by contract: DEVLOOM never writes inside the analyzed folder.',
  ].join('\n');
}

interface RenderedReport {
  text: string;
  extension: string;
  unplaced?: number;
}

function render(
  result: AnalysisResult,
  format: ReportFormat,
  comparison?: BaselineComparison,
): RenderedReport {
  switch (format) {
    case 'json':
      return { text: buildJsonReport(result, comparison), extension: 'json' };
    case 'sarif': {
      const { sarif, unplaced } = buildSarifReport(result);
      return { text: sarif, extension: 'sarif', unplaced };
    }
    case 'overview':
      return { text: buildOverviewMarkdown(result), extension: 'md' };
    case 'html':
      return { text: buildHtmlReport(result), extension: 'html' };
    case 'markdown':
    default:
      return { text: buildMarkdownReport(result), extension: 'md' };
  }
}

/** Loads and validates a baseline; a message string means "usage error". */
async function loadBaseline(path: string): Promise<Baseline | string> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch {
    return `cannot read baseline: ${resolve(path)}`;
  }
  const parsed = parseBaseline(text);
  return 'error' in parsed ? `invalid baseline ${resolve(path)}: ${parsed.error}` : parsed.baseline;
}

/** Detect aliases (including hard links) before opening an output for writing. */
async function sameReportFile(input: string, output: string): Promise<boolean> {
  if (resolve(input) === resolve(output)) return true;
  const before = await stat(input, { bigint: true });
  const after = await stat(output, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
  return after !== undefined && before.dev === after.dev && before.ino === after.ino;
}

async function run(options: CliOptions): Promise<number> {
  // Validate the baseline before spending time on the analysis, and never
  // fall back to "no baseline": a typo must not silently change the verdict.
  let baseline: Baseline | undefined;
  if (options.baseline !== undefined) {
    const loaded = await loadBaseline(options.baseline);
    if (typeof loaded === 'string') {
      process.stderr.write(`devloom: ${loaded}\n`);
      return 2;
    }
    if (options.output !== undefined && (await sameReportFile(options.baseline, options.output))) {
      process.stderr.write('devloom: --baseline and --output must refer to different files\n');
      return 2;
    }
    baseline = loaded;
  }

  const root = resolve(options.path);
  const rootStat = await stat(root).catch(() => undefined);
  if (rootStat === undefined) {
    process.stderr.write(`devloom: no such folder: ${root}\n`);
    return 2;
  }
  if (!rootStat.isDirectory()) {
    // Analyzing a file would "succeed" with zero findings and exit 0 —
    // a silent false pass in CI. Refuse it as a usage error instead.
    process.stderr.write(`devloom: not a folder: ${root}\n`);
    return 2;
  }

  const result = await analyzeWorkspace({
    root,
    workspaceName: basename(root),
    trusted: true,
    fs: new NodeFileReader(root),
    config: {
      ...(options.maxFiles === undefined ? {} : { maxFiles: options.maxFiles }),
      ...(options.maxReadChars === undefined ? {} : { maxReadChars: options.maxReadChars }),
    },
  });

  const comparison =
    baseline === undefined ? undefined : compareWithBaseline(result.findings, baseline);
  const report = render(result, options.format, comparison);
  if (options.output === undefined) {
    process.stdout.write(report.text);
  } else {
    await writeFile(options.output, report.text, 'utf8');
  }

  const failedChecks = result.checkResults.filter((check) => check.error !== undefined).length;
  const health = computeHealthScore(result.findings, failedChecks);
  const counts = { error: 0, warning: 0, info: 0, hint: 0 };
  for (const finding of result.findings) counts[finding.severity] += 1;
  const summaryParts = [
    `${counts.error} error${counts.error === 1 ? '' : 's'}`,
    `${counts.warning} warning${counts.warning === 1 ? '' : 's'}`,
    `${counts.info} info`,
    `${counts.hint} hint${counts.hint === 1 ? '' : 's'}`,
  ];
  const locationNote =
    report.unplaced !== undefined && report.unplaced > 0
      ? ` (${report.unplaced} workspace-level finding${report.unplaced === 1 ? '' : 's'} need a file path for SARIF and are not included)`
      : '';
  const baselineNote =
    comparison === undefined
      ? ''
      : ` — baseline: ${comparison.newFindings.length} new, ${comparison.known} known, ${comparison.resolved} resolved`;
  process.stderr.write(
    `devloom ${result.context.workspaceName}: ${result.findings.length} finding(s) — ` +
      `${summaryParts.join(', ')} — score ${health.score}/100 (${health.grade})` +
      `${baselineNote}${locationNote}\n`,
  );
  if (comparison !== undefined) {
    for (const finding of comparison.newFindings) {
      const where =
        finding.file === undefined
          ? ''
          : ` (${finding.file}${finding.line === undefined ? '' : `:${finding.line}`})`;
      process.stderr.write(`  new ${finding.severity}: ${finding.title}${where}\n`);
    }
  }

  return computeExitCode(comparison?.newFindings ?? result.findings, options.failOn);
}

/** Entry point; executed by bin.ts, tested directly in the unit suite. */
export async function main(argv: readonly string[]): Promise<number> {
  const parsed = parseArgs(argv);
  if (parsed.error !== undefined) {
    process.stderr.write(`devloom: ${parsed.error}\n\n${usage()}\n`);
    return 2;
  }
  const options = parsed.options;
  if (options === undefined) return 2;
  if (options.command === 'help') {
    process.stdout.write(`${usage()}\n`);
    return 0;
  }
  if (options.command === 'version') {
    process.stdout.write(`devloom ${DEVLOOM_VERSION}\n`);
    return 0;
  }
  try {
    return await run(options);
  } catch (error) {
    // Exit 1 means "findings at/above the threshold"; a crash (unwritable
    // --output, unexpected I/O error, ...) must never be mistaken for a
    // verdict, so it maps to the documented exit code 2.
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`devloom: analysis failed: ${message}\n`);
    return 2;
  }
}
