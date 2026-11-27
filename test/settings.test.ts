import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_ANALYSIS_CONFIG } from '../src/core/types';

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
  untrustedWorkspaces?: { supported?: string; description?: string };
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

  it('honestly declares limited support for untrusted workspaces', () => {
    expect(pkg.untrustedWorkspaces?.supported).toBe('limited');
    expect(pkg.untrustedWorkspaces?.description ?? '').toContain('read-only');
  });
});
