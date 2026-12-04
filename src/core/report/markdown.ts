import type { AnalysisResult, Finding, Severity } from '../types';
import { computeHealthScore } from '../doctor/score';
import { diffLines } from './diff';
import { DEVLOOM_VERSION } from './meta';

const SEVERITY_LABEL: Record<Severity, string> = {
  error: 'ERROR',
  warning: 'WARNING',
  info: 'INFO',
  hint: 'HINT',
};

function findingLocation(finding: Finding): string {
  if (finding.file === undefined) return '';
  const location = finding.line !== undefined ? `${finding.file}:${finding.line}` : finding.file;
  return finding.folder !== undefined ? `${finding.folder}/${location}` : location;
}

function codeBlock(text: string): string {
  return text
    .split('\n')
    .map((line) => `    ${line}`)
    .join('\n');
}

/**
 * Builds the Markdown report for an analysis result.
 * Read-only: contains findings, evidence and copyable fixes only.
 */
export function buildMarkdownReport(result: AnalysisResult): string {
  const { context, findings, checkResults } = result;
  const lines: string[] = [];

  lines.push('# DEVLOOM Workspace Doctor Report', '');
  const health = computeHealthScore(
    findings,
    checkResults.filter((check) => check.error !== undefined).length,
  );
  const folders = result.folders;
  lines.push(
    `- **Workspace:** ${context.workspaceName}` +
      (folders === undefined ? ` (${context.root})` : ` — ${folders.length} folders`),
  );
  lines.push(`- **Generated:** ${result.finishedAt}`);
  lines.push(`- **DEVLOOM version:** ${DEVLOOM_VERSION}`);
  lines.push(`- **Health score:** ${health.score}/100 (${health.grade} — ${health.label})`);
  if (folders !== undefined) {
    for (const folder of folders) {
      lines.push(
        `  - **${folder.name}** — ${folder.health.score}/100 (${folder.health.grade}) · ` +
          `${folder.filesScanned} file(s) · ${folder.findings} finding(s)` +
          (folder.truncated ? ' · scan truncated' : ''),
      );
    }
  }
  lines.push(
    `- **Workspace trust:** ${context.trusted ? 'trusted' : 'untrusted (limited analysis)'}`,
  );
  lines.push(
    `- **Files scanned:** ${context.files.length}${context.truncated ? ' (scan truncated)' : ''}`,
  );
  if (result.rc !== undefined) {
    lines.push(
      `- **Configuration:** .devloomrc.json applied — ${result.rc.rules} rule${result.rc.rules === 1 ? '' : 's'}, ` +
        `${result.rc.ignore} ignore pattern${result.rc.ignore === 1 ? '' : 's'}, ` +
        `${result.rc.overridden} re-severitied, ${result.rc.suppressed} suppressed`,
    );
  }
  lines.push('');

  lines.push('## Overview', '');
  const { detections } = context;
  lines.push(
    `- **Languages:** ${
      detections.languages
        .map((l) => `${l.name} (${l.supported ? 'analyzed' : 'detected only'})`)
        .join(', ') || 'none'
    }`,
  );
  lines.push(
    `- **Package managers:** ${
      detections.packageManagers
        .map((p) => `${p.name}${p.lockfile ? ` (${p.lockfile})` : ''}`)
        .join(', ') || 'none'
    }`,
  );
  lines.push(`- **Frameworks:** ${detections.frameworks.map((f) => f.name).join(', ') || 'none'}`);
  if (detections.additionalEcosystems.length > 0) {
    lines.push(`- **Detected-only ecosystems:** ${detections.additionalEcosystems.join(', ')}`);
  }
  const scriptNames = Object.keys(detections.scripts);
  if (scriptNames.length > 0) {
    lines.push(`- **Scripts:** ${scriptNames.map((s) => `\`${s}\``).join(', ')}`);
  }
  lines.push('');

  lines.push('## Summary', '');
  const counts: Record<Severity, number> = { error: 0, warning: 0, info: 0, hint: 0 };
  for (const finding of findings) counts[finding.severity] += 1;
  lines.push('| Severity | Count |', '| --- | --- |');
  for (const severity of ['error', 'warning', 'info', 'hint'] as const) {
    lines.push(`| ${SEVERITY_LABEL[severity]} | ${counts[severity]} |`);
  }
  lines.push(`| **Total** | **${findings.length}** |`, '');

  lines.push('## Findings', '');
  if (findings.length === 0) {
    lines.push('No findings — the workspace looks healthy.', '');
  }
  findings.forEach((finding, index) => {
    lines.push(`### ${index + 1}. [${SEVERITY_LABEL[finding.severity]}] ${finding.title}`, '');
    const location = findingLocation(finding);
    if (location !== '') lines.push(`- **Location:** \`${location}\``);
    lines.push(`- **Check:** \`${finding.id}\``);
    if (finding.detail !== undefined) lines.push(`- **Detail:** ${finding.detail}`);
    if (finding.fix !== undefined) {
      lines.push(`- **Suggested fix:** ${finding.fix.description}`);
      if (finding.fix.text !== undefined) {
        lines.push('', '    ' + codeBlock(finding.fix.text).trim());
      }
      if (finding.fix.preview !== undefined) {
        const diff = diffLines(finding.fix.preview.before, finding.fix.preview.after, {
          label: finding.fix.preview.file,
        });
        if (diff.changed) {
          lines.push(
            '',
            `    **Copy-only preview of \`${finding.fix.preview.file}\`** — DEVLOOM shows the change, it never applies it:`,
            '',
            '    ```diff',
            ...diff.text
              .replace(/\n$/, '')
              .split('\n')
              .map((line) => `    ${line}`),
            '    ```',
          );
        }
      }
    }
    lines.push('');
  });

  lines.push('## Checks', '');
  for (const check of checkResults) {
    const status = check.error === undefined ? 'ok' : `error: ${check.error}`;
    lines.push(
      `- \`${check.checkId}\`${check.folder !== undefined ? ` — ${check.folder}` : ''}: ` +
        `${check.findings.length} finding(s) in ${check.durationMs}ms — ${status}`,
    );
  }
  lines.push('');

  return lines.join('\n');
}
