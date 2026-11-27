import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as Record<string, unknown>;

describe('package manifest', () => {
  it('identifies as devloom', () => {
    expect(pkg.name).toBe('devloom');
    expect(pkg.version).toBe('0.1.0');
  });

  it('targets a supported VS Code engine', () => {
    expect(pkg.engines).toMatchObject({ vscode: '^1.85.0' });
  });

  it('is MIT licensed and points at the source repository', () => {
    expect(pkg.license).toBe('MIT');
    expect(pkg.repository).toMatchObject({
      type: 'git',
      url: 'https://github.com/Abolfazlrwm/Devloom.git',
    });
  });
});
