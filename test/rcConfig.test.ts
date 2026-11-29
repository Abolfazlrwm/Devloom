import { describe, expect, it } from 'vitest';
import { RC_FILENAME, applyRc, loadRc, resolveRule, type DevloomRc } from '../src/core/config/rc';
import type { Finding } from '../src/core/types';

const KNOWN_IDS = [
  'env.gitignore-env',
  'env.example-missing',
  'tsconfig.strict-missing',
  'repo.readme-missing',
];

function finding(id: string, severity: Finding['severity'], file?: string): Finding {
  return { id, severity, category: 'tooling', title: `finding ${id}`, file };
}

describe('loadRc', () => {
  it('returns nothing when the file is absent', () => {
    const outcome = loadRc(undefined, KNOWN_IDS);
    expect(outcome.rc).toBeUndefined();
    expect(outcome.findings).toEqual([]);
  });

  it('parses rules and ignore with comments and trailing commas', () => {
    const outcome = loadRc(
      `{
        // tune the doctor
        "$schema": "./schemas/devloomrc.schema.json",
        "rules": {
          "env.gitignore-env": "warning",
          "tsconfig.*": "off",
        },
        "ignore": ["vendor/"],
      }`,
      KNOWN_IDS,
    );
    expect(outcome.findings).toEqual([]);
    expect(outcome.rc).toEqual({
      rules: { 'env.gitignore-env': 'warning', 'tsconfig.*': 'off' },
      ignore: ['vendor/'],
    });
  });

  it('flags malformed JSON as an error and ignores the file', () => {
    const outcome = loadRc('{ "rules": ', KNOWN_IDS);
    expect(outcome.rc).toBeUndefined();
    expect(outcome.findings).toHaveLength(1);
    expect(outcome.findings[0]).toMatchObject({
      id: 'rc.parse-failed',
      severity: 'error',
      file: RC_FILENAME,
    });
  });

  it('flags non-object documents', () => {
    const outcome = loadRc('["rules"]', KNOWN_IDS);
    expect(outcome.rc).toBeUndefined();
    expect(outcome.findings[0]?.id).toBe('rc.not-an-object');
  });

  it('flags unknown rule keys as hints and keeps valid ones', () => {
    const outcome = loadRc(
      '{"rules": {"env.gitignore-env": "off", "nope.thing": "warning", "also-unknown": "error"}}',
      KNOWN_IDS,
    );
    expect(outcome.findings.map((f) => f.id)).toEqual(['rc.unknown-rule', 'rc.unknown-rule']);
    expect(outcome.findings.every((f) => f.severity === 'hint')).toBe(true);
    expect(outcome.rc?.rules).toEqual({ 'env.gitignore-env': 'off' });
  });

  it('flags invalid severities as errors', () => {
    const outcome = loadRc('{"rules": {"env.gitignore-env": "critical"}}', KNOWN_IDS);
    expect(outcome.findings[0]).toMatchObject({ id: 'rc.invalid-severity', severity: 'error' });
    expect(outcome.rc?.rules).toEqual({});
  });

  it('accepts family wildcards and bare families that exist', () => {
    const outcome = loadRc('{"rules": {"env.*": "info", "repo": "warning"}}', KNOWN_IDS);
    expect(outcome.findings).toEqual([]);
    expect(outcome.rc?.rules).toEqual({ 'env.*': 'info', repo: 'warning' });
  });

  it('flags a non-object rules value', () => {
    const outcome = loadRc('{"rules": ["env"]}', KNOWN_IDS);
    expect(outcome.findings[0]?.id).toBe('rc.rules-not-an-object');
    expect(outcome.rc?.rules).toEqual({});
  });

  it('flags a non-array ignore value', () => {
    const outcome = loadRc('{"ignore": "vendor/"}', KNOWN_IDS);
    expect(outcome.findings[0]).toMatchObject({ id: 'rc.invalid-ignore', severity: 'warning' });
    expect(outcome.rc?.ignore).toEqual([]);
  });

  it('flags non-string ignore entries and keeps valid ones', () => {
    const outcome = loadRc('{"ignore": ["vendor/", 3, ""]}', KNOWN_IDS);
    expect(outcome.findings).toHaveLength(2);
    expect(outcome.findings.every((f) => f.id === 'rc.invalid-ignore-entry')).toBe(true);
    expect(outcome.rc?.ignore).toEqual(['vendor/']);
  });

  it('flags unknown top-level keys but tolerates $schema', () => {
    const outcome = loadRc('{"$schema": "x", "rule": {}}', KNOWN_IDS);
    expect(outcome.findings.map((f) => f.id)).toEqual(['rc.unknown-key']);
    expect(outcome.findings[0]?.title).toContain('rule');
  });
});

describe('resolveRule', () => {
  it('prefers exact ids over wildcards over bare families', () => {
    const rules: Record<string, 'error' | 'warning' | 'info' | 'hint' | 'off'> = {
      'env.gitignore-env': 'off',
      'env.*': 'info',
      env: 'warning',
    };
    expect(resolveRule(rules, 'env.gitignore-env')).toBe('off');
    expect(resolveRule(rules, 'env.example-missing')).toBe('info');
    expect(resolveRule(rules, 'compose.port-public')).toBeUndefined();
  });
});

describe('applyRc', () => {
  it('drops findings matched by an off rule and counts them', () => {
    const rc: DevloomRc = { rules: { 'env.*': 'off' }, ignore: [] };
    const { findings, usage } = applyRc(
      [finding('env.gitignore-env', 'error'), finding('repo.readme-missing', 'warning')],
      rc,
    );
    expect(findings.map((f) => f.id)).toEqual(['repo.readme-missing']);
    expect(usage.suppressed).toBe(1);
    expect(usage.rules).toBe(1);
  });

  it('overrides severity where a rule says so', () => {
    const rc: DevloomRc = { rules: { 'repo.readme-missing': 'error' }, ignore: [] };
    const { findings, usage } = applyRc([finding('repo.readme-missing', 'warning')], rc);
    expect(findings[0]?.severity).toBe('error');
    expect(usage.overridden).toBe(1);
  });

  it('drops findings under ignored paths with gitignore semantics', () => {
    const rc: DevloomRc = { rules: {}, ignore: ['legacy/', 'generated/**'] };
    const { findings, usage } = applyRc(
      [
        finding('env.example-missing', 'warning', 'legacy/app/.env.example'),
        finding('env.example-missing', 'warning', 'generated/src/x.py'),
        finding('env.example-missing', 'warning', 'src/x.py'),
      ],
      rc,
    );
    expect(findings.map((f) => f.file)).toEqual(['src/x.py']);
    expect(usage.suppressed).toBe(2);
    expect(usage.ignore).toBe(2);
  });

  it('keeps findings without a file regardless of ignore patterns', () => {
    const rc: DevloomRc = { rules: {}, ignore: ['**'] };
    const { findings } = applyRc([finding('repo.readme-missing', 'warning')], rc);
    expect(findings).toHaveLength(1);
  });

  it('returns the input untouched for an empty configuration', () => {
    const input = [finding('env.gitignore-env', 'error', '.env')];
    const { findings, usage } = applyRc(input, { rules: {}, ignore: [] });
    expect(findings).toEqual(input);
    expect(usage).toEqual({ rules: 0, ignore: 0, overridden: 0, suppressed: 0 });
  });
});
