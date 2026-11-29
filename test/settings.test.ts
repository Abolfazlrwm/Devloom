import { readFileSync } from 'node:fs';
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
});
