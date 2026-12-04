import { describe, expect, it } from 'vitest';
import {
  buildSarifReport,
  buildSarifReportForResults,
  countUnplaced,
} from '../src/core/report/sarif';
import { DEVLOOM_VERSION } from '../src/core/report/meta';
import type { AnalysisResult, Finding } from '../src/core/types';

function finding(overrides: Partial<Finding> = {}): Finding {
  return {
    id: 'env.gitignore-env',
    severity: 'error',
    category: 'environment',
    title: '.env is not ignored by git',
    detail: 'A plain git add . would commit secrets.',
    file: '.env',
    line: 3,
    fix: { description: 'Add .env to .gitignore', text: '.env\n' },
    ...overrides,
  };
}

function resultOf(findings: readonly Finding[], workspaceName = 'w'): AnalysisResult {
  return {
    context: {
      root: `/w/${workspaceName}`,
      workspaceName,
      files: [],
      truncated: false,
      config: { maxFiles: 10, excluded: [], maxReadChars: 100 },
      detections: {
        languages: [],
        packageManagers: [],
        frameworks: [],
        scripts: {},
        additionalEcosystems: [],
      },
      trusted: true,
    },
    startedAt: '2026-01-01T00:00:00.000Z',
    finishedAt: '2026-01-01T00:00:01.000Z',
    findings: [...findings],
    checkResults: [],
  };
}

describe('buildSarifReport', () => {
  it('produces a valid SARIF 2.1.0 envelope for the tool', () => {
    const { sarif } = buildSarifReport(resultOf([finding()]));
    const parsed = JSON.parse(sarif) as {
      $schema: string;
      version: string;
      runs: Array<{
        tool: {
          driver: { name: string; version: string; informationUri: string; rules: unknown[] };
        };
        results: unknown[];
        columnKind: string;
      }>;
    };
    expect(parsed.$schema).toBe('https://json.schemastore.org/sarif-2.1.0.json');
    expect(parsed.version).toBe('2.1.0');
    expect(parsed.runs).toHaveLength(1);
    const run = parsed.runs[0];
    expect(run.tool.driver).toMatchObject({
      name: 'DEVLOOM',
      version: DEVLOOM_VERSION,
      informationUri: 'https://github.com/Abolfazlrwm/Devloom',
    });
    expect(run.columnKind).toBe('utf16CodeUnits');
  });

  it('maps severities to SARIF levels (info and hint become note)', () => {
    const { sarif } = buildSarifReport(
      resultOf([
        finding({ id: 'a', severity: 'error', file: 'a.ts' }),
        finding({ id: 'b', severity: 'warning', file: 'b.ts' }),
        finding({ id: 'c', severity: 'info', file: 'c.ts' }),
        finding({ id: 'd', severity: 'hint', file: 'd.ts' }),
      ]),
    );
    const levels = (
      JSON.parse(sarif) as { runs: Array<{ results: Array<{ level: string }> }> }
    ).runs[0].results.map((r) => r.level);
    expect(levels).toEqual(['error', 'warning', 'note', 'note']);
  });

  it('places results at the file and line, 1-based default', () => {
    const { sarif } = buildSarifReport(resultOf([finding()]));
    const run = JSON.parse(sarif) as {
      runs: Array<{
        results: Array<{
          locations: Array<{
            physicalLocation: {
              artifactLocation: { uri: string };
              region: { startLine: number };
            };
          }>;
        }>;
      }>;
    };
    const location = run.runs[0].results[0].locations[0].physicalLocation;
    expect(location.artifactLocation.uri).toBe('.env');
    expect(location.region.startLine).toBe(3);
  });

  it('defaults to line 1 when the finding has no line', () => {
    const { sarif } = buildSarifReport(resultOf([finding({ line: undefined })]));
    const run = JSON.parse(sarif) as {
      runs: Array<{
        results: Array<{
          locations: Array<{ physicalLocation: { region: { startLine: number } } }>;
        }>;
      }>;
    };
    expect(run.runs[0].results[0].locations[0].physicalLocation.region.startLine).toBe(1);
  });

  it('derives one rule per finding id with category metadata', () => {
    const { sarif } = buildSarifReport(
      resultOf([
        finding(),
        finding({ id: 'repo.readme-missing', severity: 'warning', category: 'tooling' }),
        finding(), // duplicate id: still one rule
      ]),
    );
    const rules = (
      JSON.parse(sarif) as {
        runs: Array<{
          tool: {
            driver: {
              rules: Array<{
                id: string;
                shortDescription: { text: string };
                defaultConfiguration: { level: string };
                properties: Record<string, string>;
              }>;
            };
          };
        }>;
      }
    ).runs[0].tool.driver.rules;
    expect(rules.map((r) => r.id)).toEqual(['env.gitignore-env', 'repo.readme-missing']);
    expect(rules[0].properties.category).toBe('environment');
    expect(rules[0].defaultConfiguration.level).toBe('error');
  });

  it('omits fileless findings and reports the count', () => {
    const findings = [
      finding(),
      finding({ id: 'deps.node-modules-missing', file: undefined }),
      finding({ id: 'repo.license-missing', file: '' }),
    ];
    expect(countUnplaced(findings)).toBe(2);
    const { sarif, unplaced } = buildSarifReport(resultOf(findings));
    expect(unplaced).toBe(2);
    const results = (JSON.parse(sarif) as { runs: Array<{ results: Array<{ ruleId: string }> }> })
      .runs[0].results;
    expect(results.map((r) => r.ruleId)).toEqual(['env.gitignore-env']);
  });

  it('renders a message that combines title and detail', () => {
    const { sarif } = buildSarifReport(resultOf([finding()]));
    const message = (
      JSON.parse(sarif) as { runs: Array<{ results: Array<{ message: { text: string } }> }> }
    ).runs[0].results[0].message.text;
    expect(message).toBe('.env is not ignored by git — A plain git add . would commit secrets.');
  });

  it('ends with a trailing newline', () => {
    const { sarif } = buildSarifReport(resultOf([finding()]));
    expect(sarif.endsWith('\n')).toBe(true);
    expect(sarif.endsWith('\n\n')).toBe(false);
  });
});

describe('buildSarifReportForResults (multi-root)', () => {
  it('emits one run per folder and keeps folder-relative locations', () => {
    const { sarif, unplaced } = buildSarifReportForResults([
      resultOf([finding()], 'frontend'),
      resultOf([finding({ id: 'django.debug-true' })], 'backend'),
      resultOf([finding({ id: 'deps.no-lockfile', file: undefined })], 'tools'),
    ]);
    expect(unplaced).toBe(1);
    const parsed = JSON.parse(sarif) as {
      runs: Array<{
        results: Array<{
          ruleId: string;
          locations: Array<{ physicalLocation: { artifactLocation: { uri: string } } }>;
        }>;
      }>;
    };
    expect(parsed.runs).toHaveLength(3);
    expect(parsed.runs[0].results[0].ruleId).toBe('env.gitignore-env');
    // Locations stay folder-relative: the run IS the folder root.
    expect(parsed.runs[1].results[0].locations[0].physicalLocation.artifactLocation.uri).toBe(
      '.env',
    );
    expect(parsed.runs[2].results).toHaveLength(0);
  });

  it('matches buildSarifReport byte-for-byte for a single result', () => {
    const result = resultOf([finding()]);
    expect(buildSarifReportForResults([result])).toEqual(buildSarifReport(result));
  });
});
