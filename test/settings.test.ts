import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_ANALYSIS_CONFIG } from '../src/core/types';

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
  capabilities?: {
    virtualWorkspaces?: boolean;
    untrustedWorkspaces?: { supported?: string; description?: string };
  };
  contributes?: {
    configuration?: {
      properties?: Record<string, { default?: unknown; type?: string }>;
    };
    jsonValidation?: Array<{ fileMatch: string; url: string }>;
  };
};

describe('settings contributions', () => {
  const properties = pkg.contributes?.configuration?.properties ?? {};

  it('declares scan settings with defaults matching the core defaults', () => {
    expect(properties['devloom.analysis.maxFiles']).toMatchObject({
      type: 'number',
      default: DEFAULT_ANALYSIS_CONFIG.maxFiles,
    });
    expect(properties['devloom.analysis.maxReadChars']).toMatchObject({
      type: 'number',
      default: DEFAULT_ANALYSIS_CONFIG.maxReadChars,
    });
    expect(properties['devloom.analysis.excluded']).toMatchObject({
      type: 'array',
      default: DEFAULT_ANALYSIS_CONFIG.excluded,
    });
  });

  it('declares capabilities in the schema VS Code actually reads', () => {
    expect(pkg.capabilities?.virtualWorkspaces).toBe(false);
    expect(pkg.capabilities?.untrustedWorkspaces?.supported).toBe('limited');
    expect(pkg.capabilities?.untrustedWorkspaces?.description ?? '').toContain('read-only');
  });

  it('declares the v0.4 integration settings with sane defaults', () => {
    expect(properties['devloom.problems.enabled']).toMatchObject({
      type: 'boolean',
      default: true,
    });
    expect(properties['devloom.analyze.autoRefresh']).toMatchObject({
      type: 'boolean',
      default: true,
    });
  });

  it('ships a JSON schema for .devloomrc.json and validates the file with it', () => {
    const validations = pkg.contributes?.jsonValidation ?? [];
    expect(validations).toContainEqual({
      fileMatch: '.devloomrc.json',
      url: './schemas/devloomrc.schema.json',
    });
    expect(existsSync('schemas/devloomrc.schema.json')).toBe(true);
    const schema = JSON.parse(readFileSync('schemas/devloomrc.schema.json', 'utf8')) as {
      properties: Record<string, unknown>;
    };
    expect(Object.keys(schema.properties)).toEqual(['$schema', 'rules', 'ignore']);
  });
});
