import type { AnalysisResult, Finding, Severity } from '../types';
import { computeHealthScore } from '../doctor/score';
import { diffLines } from './diff';
import { DEVLOOM_VERSION } from './meta';

/**
 * Self-contained single-file HTML report.
 *
 * One `buildHtmlReport` call produces a complete HTML document with every
 * style inlined — no JavaScript, no fonts, no images, no network requests.
 * The file renders correctly when opened locally, attached to an issue,
 * e-mailed or dropped into CI artifacts, which makes it the natural format
 * for sharing a DEVLOOM verdict with someone who does not run the
 * extension or the CLI.
 *
 * Like every report layer, this module is pure: it reads nothing from disk
 * and never mutates the workspace. Fixes and diffs shown here stay
 * copy-only, exactly as in the editor.
 */

const SEVERITY_LABEL: Record<Severity, string> = {
  error: 'ERROR',
  warning: 'WARNING',
  info: 'INFO',
  hint: 'HINT',
};

const SEVERITY_COLOR: Record<Severity, string> = {
  error: '#f85149',
  warning: '#d29922',
  info: '#58a6ff',
  hint: '#8b949e',
};

const SEVERITIES: readonly Severity[] = ['error', 'warning', 'info', 'hint'];

/** Traffic-light color for the score ring, stepped like the grade bands. */
function scoreColor(score: number): string {
  if (score >= 80) return '#3fb950';
  if (score >= 60) return '#d29922';
  if (score >= 40) return '#db6d28';
  return '#f85149';
}

/**
 * Content-Security-Policy of the HTML report: inline styles only (the
 * report ships its CSS inline), data: images, nothing else.
 */
export const REPORT_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";

/** Escapes a dynamic value for safe interpolation into HTML text or attributes. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** SVG donut showing the health score; no external assets required. */
function scoreRing(score: number): string {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const filled = (Math.max(0, Math.min(100, score)) / 100) * circumference;
  const color = scoreColor(score);
  return (
    `<svg class="ring" viewBox="0 0 128 128" role="img" aria-label="Health score ${score} of 100">` +
    `<circle cx="64" cy="64" r="${radius}" fill="none" stroke="#21262d" stroke-width="10"/>` +
    `<circle cx="64" cy="64" r="${radius}" fill="none" stroke="${color}" stroke-width="10" ` +
    `stroke-linecap="round" stroke-dasharray="${filled} ${circumference}" transform="rotate(-90 64 64)"/>` +
    `<text x="64" y="62" text-anchor="middle" class="ring-score">${score}</text>` +
    `<text x="64" y="82" text-anchor="middle" class="ring-unit">/ 100</text>` +
    `</svg>`
  );
}

/** Renders one unified-diff line as a colored span, with the content escaped. */
function diffLineSpan(line: string): string {
  const safe = escapeHtml(line);
  if (line.startsWith('---') || line.startsWith('+++'))
    return `<span class="d-file">${safe}</span>`;
  if (line.startsWith('@@')) return `<span class="d-hunk">${safe}</span>`;
  if (line.startsWith('+')) return `<span class="d-add">${safe}</span>`;
  if (line.startsWith('-')) return `<span class="d-del">${safe}</span>`;
  return `<span class="d-ctx">${safe}</span>`;
}

/** Renders the fenced diff block shown under a fix preview. */
function diffHtml(text: string): string {
  const rows = text.replace(/\n$/, '').split('\n').map(diffLineSpan);
  return `<pre class="diff">${rows.join('\n')}</pre>`;
}

/** `folder/file:line` location, matching the other report layers. */
function findingLocation(finding: Finding): string {
  if (finding.file === undefined) return '';
  const location = finding.line !== undefined ? `${finding.file}:${finding.line}` : finding.file;
  return finding.folder !== undefined ? `${finding.folder}/${location}` : location;
}

function chip(label: string, value: string): string {
  return `<span class="chip"><span class="chip-k">${escapeHtml(label)}</span> ${escapeHtml(value)}</span>`;
}

function severityBar(counts: Record<Severity, number>, total: number): string {
  const rows = SEVERITIES.map((severity) => {
    const count = counts[severity];
    const width = total === 0 ? 0 : Math.round((count / total) * 100);
    return (
      `<div class="sev-row"><span class="sev-label" style="color:${SEVERITY_COLOR[severity]}">` +
      `${SEVERITY_LABEL[severity]}</span>` +
      `<span class="sev-track"><span class="sev-fill" style="width:${width}%;background:${SEVERITY_COLOR[severity]}"></span></span>` +
      `<span class="sev-count">${count}</span></div>`
    );
  });
  return rows.join('');
}

function findingCard(finding: Finding, index: number): string {
  const badge = `<span class="badge" style="color:${SEVERITY_COLOR[finding.severity]};border-color:${SEVERITY_COLOR[finding.severity]}">${SEVERITY_LABEL[finding.severity]}</span>`;
  const parts: string[] = [];
  parts.push(
    `<article class="finding">`,
    `<h3><span class="fnum">#${index + 1}</span>${badge} ${escapeHtml(finding.title)}</h3>`,
    `<div class="fmeta">`,
    `<span class="fmeta-item"><span class="fmeta-k">check</span> <code>${escapeHtml(finding.id)}</code></span>`,
    `<span class="fmeta-item"><span class="fmeta-k">category</span> ${escapeHtml(finding.category)}</span>`,
  );
  const location = findingLocation(finding);
  if (location !== '') {
    parts.push(
      `<span class="fmeta-item"><span class="fmeta-k">location</span> <code>${escapeHtml(location)}</code></span>`,
    );
  }
  parts.push(`</div>`);
  if (finding.detail !== undefined) {
    parts.push(`<p class="fdetail">${escapeHtml(finding.detail)}</p>`);
  }
  if (finding.fix !== undefined) {
    parts.push(
      `<p class="fdetail"><strong>Suggested fix:</strong> ${escapeHtml(finding.fix.description)}</p>`,
    );
    if (finding.fix.text !== undefined) {
      parts.push(`<pre class="fixtext">${escapeHtml(finding.fix.text)}</pre>`);
    }
    if (finding.fix.preview !== undefined) {
      const diff = diffLines(finding.fix.preview.before, finding.fix.preview.after, {
        label: finding.fix.preview.file,
      });
      if (diff.changed) {
        parts.push(
          `<p class="fdetail">Copy-only preview of <code>${escapeHtml(finding.fix.preview.file)}</code> — ` +
            `DEVLOOM shows the change, it never applies it:</p>`,
          diffHtml(diff.text),
        );
      }
    }
  }
  parts.push(`</article>`);
  return parts.join('\n');
}

const STYLES = `
:root{color-scheme:dark}
*{box-sizing:border-box;margin:0;padding:0}
body{background:#0d1117;color:#e6edf3;font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif}
.wrap{max-width:1060px;margin:0 auto;padding:32px 24px 48px}
a{color:#58a6ff}
code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.9em;background:#161b22;border:1px solid #30363d;border-radius:4px;padding:1px 5px}
.brand{border-bottom:1px solid #30363d;padding-bottom:20px;margin-bottom:24px}
.brand .logo{display:inline-flex;align-items:center;gap:10px;font-weight:700;letter-spacing:.18em;font-size:14px;color:#58a6ff}
.brand h1{font-size:26px;margin-top:10px}
.brand .meta{color:#8b949e;margin-top:6px;font-size:14px}
.brand .meta strong{color:#e6edf3}
.dashboard{display:grid;grid-template-columns:280px 1fr;gap:16px;margin-bottom:24px}
@media(max-width:760px){.dashboard{grid-template-columns:1fr}}
.card{background:#161b22;border:1px solid #30363d;border-radius:10px;padding:20px}
.score-card{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}
.ring{width:150px;height:150px}
.ring-score{font-size:34px;font-weight:700;fill:#e6edf3}
.ring-unit{font-size:12px;fill:#8b949e}
.grade{margin-top:10px;font-weight:600}
.grade-label{color:#8b949e;font-size:13px;margin-top:2px}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:14px}
@media(max-width:640px){.stats{grid-template-columns:repeat(2,1fr)}}
.stat .n{font-size:22px;font-weight:700;display:block}
.stat .l{color:#8b949e;font-size:12px}
.sev-row{display:grid;grid-template-columns:74px 1fr 34px;align-items:center;gap:10px;margin-top:6px}
.sev-label{font-size:11px;font-weight:700;letter-spacing:.06em}
.sev-track{height:8px;background:#21262d;border-radius:4px;overflow:hidden}
.sev-fill{display:block;height:100%;border-radius:4px}
.sev-count{text-align:right;font-variant-numeric:tabular-nums;color:#8b949e;font-size:13px}
.section{margin-top:28px}
.section>h2{font-size:18px;margin-bottom:12px;padding-bottom:8px;border-bottom:1px solid #30363d}
.folder-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}
.folder-card h3{font-size:15px;margin-bottom:8px}
.folder-card .frow{display:flex;justify-content:space-between;color:#8b949e;font-size:13px;margin-top:4px}
.folder-card .frow b{color:#e6edf3;font-variant-numeric:tabular-nums}
.chips{display:flex;flex-wrap:wrap;gap:8px}
.chip{background:#161b22;border:1px solid #30363d;border-radius:999px;padding:3px 12px;font-size:13px}
.chip-k{color:#58a6ff;font-weight:600;margin-right:4px}
.finding{background:#161b22;border:1px solid #30363d;border-left:3px solid #30363d;border-radius:8px;padding:16px 18px;margin-bottom:12px}
.finding h3{font-size:15px;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.fnum{color:#8b949e;font-weight:600;font-size:13px;font-variant-numeric:tabular-nums}
.badge{font-size:10px;font-weight:700;letter-spacing:.08em;border:1px solid;border-radius:4px;padding:2px 7px;white-space:nowrap}
.fmeta{display:flex;flex-wrap:wrap;gap:6px 16px;margin-top:8px;color:#8b949e;font-size:13px}
.fmeta-k{color:#8b949e;margin-right:2px}
.fdetail{margin-top:10px;font-size:14px;color:#c9d1d9}
.fixtext{background:#0d1117;border:1px solid #30363d;border-radius:6px;padding:10px 12px;margin-top:10px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px;white-space:pre-wrap;word-break:break-word;color:#c9d1d9}
.diff{background:#0d1117;border:1px solid #30363d;border-radius:6px;padding:10px 12px;margin-top:10px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px;white-space:pre-wrap;word-break:break-word}
.d-add{display:inline-block;width:100%;background:rgba(46,160,67,.18);color:#7ee787}
.d-del{display:inline-block;width:100%;background:rgba(248,81,73,.18);color:#ffa198}
.d-hunk{display:inline-block;width:100%;color:#58a6ff;background:rgba(88,166,255,.12)}
.d-file{display:inline-block;width:100%;color:#8b949e;font-weight:600}
.d-ctx{display:inline-block;width:100%;color:#c9d1d9}
table{width:100%;border-collapse:collapse;font-size:13.5px}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid #21262d}
th{color:#8b949e;font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:.05em}
td code{white-space:nowrap}
.ok{color:#3fb950}.fail{color:#f85149}
.empty{background:rgba(63,185,80,.1);border:1px solid #2ea043;color:#7ee787;border-radius:8px;padding:14px 16px;font-weight:600}
.footnote{color:#8b949e;font-size:13px;margin-top:10px}
footer{margin-top:36px;border-top:1px solid #30363d;padding-top:16px;color:#8b949e;font-size:13px;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
@media print{body{background:#fff;color:#111}.card,.finding,.chip,code,.fixtext,.diff{background:#fff;border-color:#ccc}}
`;

/**
 * Builds the complete single-file HTML report for an analysis result.
 * Every dynamic value is escaped; the output contains no JavaScript and no
 * external references.
 */
export function buildHtmlReport(result: AnalysisResult): string {
  const { context, findings, checkResults } = result;
  const health = computeHealthScore(
    findings,
    checkResults.filter((check) => check.error !== undefined).length,
  );
  const folders = result.folders;

  const counts: Record<Severity, number> = { error: 0, warning: 0, info: 0, hint: 0 };
  for (const finding of findings) counts[finding.severity] += 1;

  const parts: string[] = [];
  parts.push(
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    // Defense in depth: the report is static and every value is escaped,
    // but it is a file people open from disk and attach to tickets. The
    // policy forbids scripts, external fetches, forms and <base> outright.
    `<meta http-equiv="Content-Security-Policy" content="${REPORT_CSP}">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>DEVLOOM Report — ${escapeHtml(context.workspaceName)}</title>`,
    `<style>${STYLES}</style>`,
    '</head>',
    '<body>',
    '<main class="wrap">',
    '<header class="brand">',
    '<span class="logo"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">' +
      '<path d="M7 0L14 7L7 14L0 7Z" fill="#58a6ff"/></svg>DEVLOOM</span>',
    '<h1>Workspace Doctor Report</h1>',
    '<p class="meta">Workspace <strong>' +
      escapeHtml(context.workspaceName) +
      '</strong>' +
      (folders === undefined ? '' : ` — ${folders.length} folders`) +
      ` · Generated ${escapeHtml(result.finishedAt)} · DEVLOOM ${escapeHtml(DEVLOOM_VERSION)}</p>`,
    '</header>',
  );

  // Dashboard: score ring on the left, stat tiles and severity bars on the right.
  parts.push(
    '<section class="dashboard">',
    '<div class="card score-card">',
    scoreRing(health.score),
    `<div class="grade" style="color:${scoreColor(health.score)}">${escapeHtml(health.grade)}</div>`,
    `<div class="grade-label">${escapeHtml(health.label)}</div>`,
    '</div>',
    '<div class="card">',
    '<div class="stats">',
    `<div class="stat"><span class="n">${context.files.length}</span><span class="l">files scanned${context.truncated ? ' (truncated)' : ''}</span></div>`,
    `<div class="stat"><span class="n">${findings.length}</span><span class="l">findings</span></div>`,
    `<div class="stat"><span class="n">${checkResults.length}</span><span class="l">checks run</span></div>`,
    `<div class="stat"><span class="n">${context.trusted ? 'trusted' : 'limited'}</span><span class="l">workspace trust</span></div>`,
    '</div>',
    severityBar(counts, findings.length),
    '</div>',
    '</section>',
  );

  // Per-folder verdicts, only for multi-root merges.
  if (folders !== undefined) {
    const cards = folders
      .map(
        (folder) =>
          `<div class="card folder-card"><h3>${escapeHtml(folder.name)}</h3>` +
          `<div class="frow"><span>score</span><b style="color:${scoreColor(folder.health.score)}">${folder.health.score}/100 (${escapeHtml(folder.health.grade)} — ${escapeHtml(folder.health.label)})</b></div>` +
          `<div class="frow"><span>files scanned</span><b>${folder.filesScanned}${folder.truncated ? ' (truncated)' : ''}</b></div>` +
          `<div class="frow"><span>findings</span><b>${folder.findings}</b></div>` +
          `<div class="frow"><span>failed checks</span><b>${folder.failedChecks}</b></div>` +
          '</div>',
      )
      .join('\n');
    parts.push(
      '<section class="section"><h2>Folders</h2><div class="folder-grid">' +
        cards +
        '</div></section>',
    );
  }

  // What the doctor recognized in the workspace.
  const { detections } = context;
  const chips: string[] = [];
  for (const language of detections.languages) {
    chips.push(chip(language.name, language.supported ? 'analyzed' : 'detected only'));
  }
  for (const manager of detections.packageManagers) {
    chips.push(chip(manager.name, manager.lockfile ?? 'no lockfile'));
  }
  for (const framework of detections.frameworks) {
    chips.push(chip('framework', framework.name));
  }
  for (const ecosystem of detections.additionalEcosystems) {
    chips.push(chip('detected only', ecosystem));
  }
  const scriptNames = Object.keys(detections.scripts);
  for (const script of scriptNames) {
    chips.push(chip('script', script));
  }
  if (chips.length > 0) {
    parts.push(
      '<section class="section"><h2>Detections</h2><div class="chips">' +
        chips.join('') +
        '</div></section>',
    );
  }

  if (result.rc !== undefined) {
    parts.push(
      '<section class="section"><h2>Configuration</h2>' +
        `<p class="footnote">.devloomrc.json applied — ${result.rc.rules} rule${result.rc.rules === 1 ? '' : 's'}, ` +
        `${result.rc.ignore} ignore pattern${result.rc.ignore === 1 ? '' : 's'}, ` +
        `${result.rc.overridden} re-severitied, ${result.rc.suppressed} suppressed.</p></section>`,
    );
  }

  // Findings.
  parts.push('<section class="section"><h2>Findings</h2>');
  if (findings.length === 0) {
    parts.push('<div class="empty">No findings — the workspace looks healthy.</div>');
  } else {
    findings.forEach((finding, index) => {
      parts.push(findingCard(finding, index));
    });
  }
  parts.push(
    '<p class="footnote">DEVLOOM is a read-only doctor: every fix above is a suggestion ' +
      'to copy, never an applied change.</p>',
  );
  parts.push('</section>');

  // Checks table.
  parts.push(
    '<section class="section"><h2>Checks</h2><table><thead><tr>' +
      '<th>Check</th><th>Folder</th><th>Findings</th><th>Duration</th><th>Status</th>' +
      '</tr></thead><tbody>',
  );
  for (const check of checkResults) {
    const failed = check.error !== undefined;
    parts.push(
      `<tr><td><code>${escapeHtml(check.checkId)}</code></td>` +
        `<td>${check.folder === undefined ? '—' : escapeHtml(check.folder)}</td>` +
        `<td>${check.findings.length}</td>` +
        `<td>${check.durationMs}ms</td>` +
        `<td class="${failed ? 'fail' : 'ok'}">${failed ? escapeHtml(`error: ${check.error}`) : 'ok'}</td></tr>`,
    );
  }
  parts.push('</tbody></table></section>');

  parts.push(
    '<footer>',
    `<span>Generated by DEVLOOM ${escapeHtml(DEVLOOM_VERSION)} — read-only workspace doctor.</span>`,
    `<span>Finished ${escapeHtml(result.finishedAt)}</span>`,
    '</footer>',
    '</main>',
    '</body>',
    '</html>',
  );

  return parts.join('\n');
}
