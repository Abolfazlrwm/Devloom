import { parseGitignore, isGitIgnored } from '../doctor/gitignore';
import { parseJsonc } from '../doctor/jsonc';
import type { Finding, Severity } from '../types';

/**
 * Workspace-level DEVLOOM configuration (`.devloomrc.json`).
 *
 * Lets a team tune the doctor without touching VS Code settings:
 *
 * ```jsonc
 * {
 *   // Re-severity or silence whole check families.
 *   "rules": {
 *     "repo.license-missing": "off",
 *     "tsconfig.*": "warning"
 *   },
 *   // gitignore-style paths whose findings are dropped entirely.
 *   "ignore": ["vendor/", "legacy/**"]
 * }
 * ```
 *
 * The file is parsed with the tolerant JSONC parser (comments and trailing
 * commas are fine), validated against the real check registry, and every
 * problem with the file itself becomes a finding so misconfiguration is
 * loud instead of silently ignored.
 */

/** Filename DEVLOOM looks for in the workspace root. */
export const RC_FILENAME = '.devloomrc.json';

/** A rule value: a severity to enforce, or `off` to suppress. */
export type RuleSeverity = Severity | 'off';

const SEVERITIES: readonly string[] = ['error', 'warning', 'info', 'hint', 'off'];

/** Parsed, validated configuration. */
export interface DevloomRc {
  /** Check id (`env.example-missing`), family wildcard (`env.*`) or bare family (`env`). */
  rules: Record<string, RuleSeverity>;
  /** gitignore-style path patterns; findings inside them are dropped. */
  ignore: string[];
}

/** Outcome of reading and validating the rc file. */
export interface RcLoadOutcome {
  /** Parsed configuration; undefined when absent or unparsable. */
  rc: DevloomRc | undefined;
  /** Findings describing problems with the rc file itself. */
  findings: Finding[];
}

/** How the configuration shaped the final finding list. */
export interface RcUsage {
  /** Recognized rule entries (after dropping invalid ones). */
  rules: number;
  /** Recognized ignore patterns. */
  ignore: number;
  /** Findings whose severity was overridden by a rule. */
  overridden: number;
  /** Findings suppressed (rule `off` or ignored path). */
  suppressed: number;
}

const RULE_KEY_PATTERN = /^([a-z][a-z0-9-]*)(\.[a-z][a-z0-9-]*)?(\.\*)?$/;

function rcFinding(id: string, severity: Severity, title: string, detail?: string): Finding {
  return {
    id,
    severity,
    category: 'tooling',
    title,
    detail,
    file: RC_FILENAME,
    fix: {
      description: 'Open .devloomrc.json to fix this configuration problem.',
      text: '{\n  "rules": {\n    "env.gitignore-env": "warning"\n  },\n  "ignore": []\n}',
    },
  };
}

/**
 * Parses the text of `.devloomrc.json` (as returned by `FileReader.read`,
 * i.e. `undefined` when absent) and validates it against the known check
 * ids. Unknown keys and invalid values produce findings instead of throws.
 */
export function loadRc(text: string | undefined, knownCheckIds: readonly string[]): RcLoadOutcome {
  if (text === undefined) return { rc: undefined, findings: [] };

  const parsed = parseJsonc(text);
  if (parsed.value === undefined) {
    return {
      rc: undefined,
      findings: [
        rcFinding(
          'rc.parse-failed',
          'error',
          '.devloomrc.json is not valid JSON',
          parsed.error === undefined
            ? 'The file could not be parsed. DEVLOOM ignores it and runs with default configuration.'
            : `Parse error: ${parsed.error}. DEVLOOM ignores the file and runs with defaults.`,
        ),
      ],
    };
  }

  if (typeof parsed.value !== 'object' || parsed.value === null || Array.isArray(parsed.value)) {
    return {
      rc: undefined,
      findings: [
        rcFinding(
          'rc.not-an-object',
          'error',
          '.devloomrc.json must contain a JSON object',
          'The top-level value must be an object like { "rules": { ... }, "ignore": [ ... ] }. DEVLOOM ignores the file and runs with defaults.',
        ),
      ],
    };
  }

  const findings: Finding[] = [];
  const known = new Set(knownCheckIds);
  const families = new Set(knownCheckIds.map((id) => id.split('.')[0]));
  const rules: Record<string, RuleSeverity> = {};
  const ignore: string[] = [];
  const unknownKeys: string[] = [];

  for (const [key, value] of Object.entries(parsed.value)) {
    if (key === '$schema') continue;

    if (key === 'rules') {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        findings.push(
          rcFinding(
            'rc.rules-not-an-object',
            'error',
            '"rules" must be an object mapping check ids to severities',
            'Example: { "rules": { "env.gitignore-env": "warning", "tsconfig.*": "off" } }.',
          ),
        );
        continue;
      }
      for (const [ruleKey, ruleValue] of Object.entries(value)) {
        if (typeof ruleValue !== 'string' || !SEVERITIES.includes(ruleValue)) {
          findings.push(
            rcFinding(
              'rc.invalid-severity',
              'error',
              `Rule "${ruleKey}" has an invalid value`,
              `Allowed values: ${SEVERITIES.join(', ')}. Found: ${JSON.stringify(ruleValue)}.`,
            ),
          );
          continue;
        }
        if (!RULE_KEY_PATTERN.test(ruleKey) || !ruleKeyIsKnown(ruleKey, known, families)) {
          findings.push(
            rcFinding(
              'rc.unknown-rule',
              'hint',
              `Rule "${ruleKey}" matches no known check`,
              `Known families: ${[...families].sort().join(', ')}. Run "Devloom: Export Report (JSON)" to see the exact finding ids DEVLOOM produces.`,
            ),
          );
          continue;
        }
        rules[ruleKey] = ruleValue as RuleSeverity;
      }
      continue;
    }

    if (key === 'ignore') {
      if (!Array.isArray(value)) {
        findings.push(
          rcFinding(
            'rc.invalid-ignore',
            'warning',
            '"ignore" must be an array of path patterns',
            'Example: { "ignore": ["vendor/", "generated/**"] }. Patterns follow gitignore semantics.',
          ),
        );
        continue;
      }
      for (const entry of value) {
        if (typeof entry !== 'string' || entry.trim() === '') {
          findings.push(
            rcFinding(
              'rc.invalid-ignore-entry',
              'warning',
              `"ignore" contains a non-string entry: ${JSON.stringify(entry)}`,
              'Every entry must be a gitignore-style path pattern like "vendor/" or "legacy/".',
            ),
          );
          continue;
        }
        ignore.push(entry);
      }
      continue;
    }

    unknownKeys.push(key);
  }

  if (unknownKeys.length > 0) {
    findings.push(
      rcFinding(
        'rc.unknown-key',
        'hint',
        `Unknown configuration key${unknownKeys.length === 1 ? '' : 's'}: ${unknownKeys.join(', ')}`,
        'Supported keys: "rules" and "ignore".',
      ),
    );
  }

  return { rc: { rules, ignore }, findings };
}

function ruleKeyIsKnown(ruleKey: string, known: Set<string>, families: Set<string>): boolean {
  if (known.has(ruleKey)) return true;
  const family = ruleKey.split('.')[0];
  if (ruleKey.endsWith('.*')) return families.has(family);
  return families.has(ruleKey);
}

/**
 * Resolves the configured severity for a finding id: exact id first, then
 * the `family.*` wildcard, then the bare family name. `undefined` means no
 * rule applies.
 */
export function resolveRule(
  rules: Record<string, RuleSeverity>,
  findingId: string,
): RuleSeverity | undefined {
  const exact = rules[findingId];
  if (exact !== undefined) return exact;
  const family = findingId.split('.')[0];
  return rules[`${family}.*`] ?? rules[family];
}

/**
 * Applies a parsed configuration to a finding list: findings matched by a
 * rule set to `off` or living under an ignored path are dropped, and the
 * severity of the rest is overridden where a rule says so.
 */
export function applyRc(
  findings: readonly Finding[],
  rc: DevloomRc,
): { findings: Finding[]; usage: RcUsage } {
  const patterns = parseGitignore(rc.ignore.join('\n'));
  const kept: Finding[] = [];
  const usage: RcUsage = {
    rules: Object.keys(rc.rules).length,
    ignore: rc.ignore.length,
    overridden: 0,
    suppressed: 0,
  };

  for (const finding of findings) {
    const rule = resolveRule(rc.rules, finding.id);
    if (rule === 'off') {
      usage.suppressed += 1;
      continue;
    }
    if (finding.file !== undefined && isGitIgnored(patterns, finding.file)) {
      usage.suppressed += 1;
      continue;
    }
    if (rule !== undefined && rule !== finding.severity) {
      kept.push({ ...finding, severity: rule });
      usage.overridden += 1;
    } else {
      kept.push(finding);
    }
  }

  return { findings: kept, usage };
}
