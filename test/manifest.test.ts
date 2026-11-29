import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEVLOOM_VERSION } from '../src/core/report/meta';

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as Record<string, unknown>;

describe('package manifest', () => {
  it('identifies as devloom', () => {
    expect(pkg.name).toBe('devloom');
    expect(pkg.version).toBe(DEVLOOM_VERSION);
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

  it('presents marketplace badges, banner and links', () => {
    expect(pkg.homepage).toBe('https://github.com/Abolfazlrwm/Devloom#readme');
    expect(pkg.bugs).toMatchObject({ url: 'https://github.com/Abolfazlrwm/Devloom/issues' });
    expect(pkg.galleryBanner).toMatchObject({ color: '#0f172a', theme: 'dark' });
    const badges = pkg.badges as { description: string }[];
    expect(badges.map((b) => b.description)).toContain('CI');
  });
});
