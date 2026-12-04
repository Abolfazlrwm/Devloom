import type { AnalysisResult, Finding, Severity } from '../types';
import { SEVERITY_ORDER } from '../types';
import { computeHealthScore } from '../doctor/score';
import { DEVLOOM_VERSION } from './meta';

const SEVERITIES: readonly Severity[] = ['error', 'warning', 'info', 'hint'];

const SEVERITY_LABEL: Record<Severity, string> = {
  error: 'ERROR',
  warning: 'WARNING',
  info: 'INFO',
  hint: 'HINT',
};

const SEVERITY_WORD: Record<Severity, string> = {
  error: 'error',
  warning: 'warning',
  info: 'info',
  hint: 'hint',
};

function countSeverities(findings: readonly Finding[]): Record<Severity, number> {
  const counts: Record<Severity, number> = { error: 0, warning: 0, info: 0, hint: 0 };
  for (const finding of findings) counts[finding.severity] += 1;
  return counts;
}

function locationOf(finding: Finding): string {
  if (finding.file === undefined) return '';
  const location = finding.line !== undefined ? `${finding.file}:${finding.line}` : finding.file;
  return finding.folder !== undefined ? `${finding.folder}/${location}` : location;
}

function cell(text: string): string {
  return text.replace(/\|/g, '\\|');
}

/** One-line human verdict for the overall workspace health. */
export function healthVerdict(findings: readonly Finding[]): string {
  if (findings.length === 0) return 'All checks passed — this workspace looks healthy.';
  const counts = countSeverities(findings);
  const parts: string[] = [];
  for (const severity of SEVERITIES) {
    if (counts[severity] === 0) continue;
    const word = SEVERITY_WORD[severity];
    parts.push(`${counts[severity]} ${word}${counts[severity] === 1 ? '' : 's'}`);
  }
  return counts.error > 0
    ? `${parts.join(', ')} — fixes needed.`
    : `${parts.join(', ')} — worth a look.`;
}

/**
 * Compact Markdown overview of an analysis result, rendered in the built-in
 * Markdown preview through the virtual document `devloom-report:overview.md`.
 * Contains detection metadata and finding summaries only — never file
 * contents or environment values.
 */
export function buildOverviewMarkdown(result: AnalysisResult): string {
  const { context, findings, checkResults } = result;
  const { detections } = context;
  const counts = countSeverities(findings);
  const health = computeHealthScore(
    findings,
    checkResults.filter((check) => check.error !== undefined).length,
  );
  const lines: string[] = [];
  const folders = result.folders;

  lines.push('# DEVLOOM — Workspace Doctor', '');
  lines.push(
    `**Workspace:** ${cell(context.workspaceName)}` +
      (folders === undefined ? ` (${cell(context.root)})` : ` — ${folders.length} folders`),
  );
  lines.push(`**Generated:** ${result.finishedAt}`);
  lines.push(`**Health score:** ${health.score}/100 — ${health.grade} (${health.label})`);
  lines.push(
    `**Files scanned:** ${context.files.length}` +
      `${context.truncated ? ' (scan truncated at the configured limit)' : ''}` +
      ` · **Workspace trust:** ${context.trusted ? 'trusted' : 'untrusted — limited analysis'}`,
  );
  if (folders !== undefined) {
    lines.push('');
    for (const folder of folders) {
      lines.push(
        `- **${cell(folder.name)}** — ${folder.health.score}/100 (${folder.health.grade}) · ` +
          `${folder.filesScanned} file${folder.filesScanned === 1 ? '' : 's'} · ` +
          `${folder.findings} finding${folder.findings === 1 ? '' : 's'}` +
          (folder.truncated ? ' · scan truncated' : ''),
      );
    }
  }
  lines.push('', `> ${healthVerdict(findings)}`, '');

  if (result.rc !== undefined) {
    lines.push(
      `_Configuration: .devloomrc.json — ${result.rc.suppressed} finding${result.rc.suppressed === 1 ? '' : 's'} suppressed, ${result.rc.overridden} re-severitied._`,
      '',
    );
  }

  lines.push('## Stack', '');
  lines.push('| Area | Detected |', '| --- | --- |');
  lines.push(
    `| Languages | ${cell(detections.languages.map((l) => `${l.name} (${l.supported ? 'analyzed' : 'detected only'})`).join(', ') || 'none')} |`,
  );
  lines.push(
    `| Package managers | ${cell(detections.packageManagers.map((p) => (p.lockfile === undefined ? p.name : `${p.name} — ${p.lockfile}`)).join(', ') || 'none')} |`,
  );
  lines.push(
    `| Frameworks | ${cell(detections.frameworks.map((f) => f.name).join(', ') || 'none')} |`,
  );
  const scriptNames = Object.keys(detections.scripts);
  lines.push(`| Scripts | ${cell(scriptNames.map((s) => `\`${s}\``).join(', ') || 'none')} |`);
  if (detections.additionalEcosystems.length > 0) {
    lines.push(`| Other ecosystems | ${cell(detections.additionalEcosystems.join(', '))} |`);
  }
  lines.push('');

  lines.push('## Findings', '');
  lines.push('| Severity | Count |', '| --- | --- |');
  for (const severity of SEVERITIES) {
    if (counts[severity] > 0) lines.push(`| ${SEVERITY_LABEL[severity]} | ${counts[severity]} |`);
  }
  lines.push(`| **Total** | **${findings.length}** |`, '');

  if (findings.length > 0) {
    lines.push('### Highest-priority findings', '');
    const sorted = [...findings].sort(
      (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity],
    );
    const top = sorted.slice(0, 8);
    top.forEach((finding, index) => {
      const location = locationOf(finding);
      const suffix =
        (location === '' ? '' : ` — \`${cell(location)}\``) +
        (finding.fix !== undefined ? ' · fix available' : '');
      lines.push(
        `${index + 1}. **[${SEVERITY_LABEL[finding.severity]}] ${cell(finding.title)}**${suffix}`,
      );
    });
    if (sorted.length > top.length) {
      lines.push(
        `… and ${sorted.length - top.length} more — export the full report for all of them.`,
      );
    }
    lines.push('');
  }

  const failed = checkResults.filter((check) => check.error !== undefined);
  if (failed.length > 0) {
    lines.push('## Checks that could not run', '');
    for (const check of failed) {
      lines.push(`- \`${cell(check.checkId)}\` — ${cell(check.error ?? 'unknown error')}`);
    }
    lines.push('');
  }

  lines.push('## Next steps', '');
  lines.push('- Click a finding in the DEVLOOM sidebar to jump to its `file:line`.');
  lines.push('- Use the row actions to copy a fix, or ask the optional AI assistant (BYOK).');
  lines.push('- Export the complete report with **Devloom: Export Report (JSON/Markdown)**.');
  lines.push('');
  lines.push('---', '');
  lines.push(
    `_Generated read-only by **DEVLOOM v${DEVLOOM_VERSION}** — no workspace files were modified._`,
    '',
  );

  return lines.join('\n');
}
