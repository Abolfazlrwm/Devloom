import { describe, expect, it } from 'vitest';
import { parsePackageJson } from '../src/core/analyzer/packageJson';

describe('parsePackageJson', () => {
  it('parses scripts and dependencies', () => {
    const parsed = parsePackageJson(
      JSON.stringify({
        name: 'demo',
        scripts: { dev: 'node index.js' },
        dependencies: { express: '^4.0.0' },
        devDependencies: { typescript: '~5.6.0' },
      }),
    );
    expect(parsed).toEqual({
      name: 'demo',
      scripts: { dev: 'node index.js' },
      dependencies: { express: '^4.0.0' },
      devDependencies: { typescript: '~5.6.0' },
      packageManager: undefined,
    });
  });

  it('extracts the packageManager field', () => {
    const parsed = parsePackageJson('{"packageManager":"pnpm@9.15.9"}');
    expect(parsed?.packageManager).toBe('pnpm@9.15.9');
  });

  it('returns undefined for invalid JSON or non-objects', () => {
    expect(parsePackageJson('not json')).toBeUndefined();
    expect(parsePackageJson('[]')).toBeUndefined();
    expect(parsePackageJson('"string"')).toBeUndefined();
    expect(parsePackageJson('{}')).toBeDefined();
  });
});
