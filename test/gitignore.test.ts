import { describe, expect, it } from 'vitest';
import { isGitIgnored, parseGitignore } from '../src/core/doctor/gitignore';

function ignored(content: string, path: string): boolean {
  return isGitIgnored(parseGitignore(content), path);
}

describe('gitignore matching', () => {
  it('matches exact names at any depth', () => {
    expect(ignored('.env', '.env')).toBe(true);
    expect(ignored('.env', 'backend/.env')).toBe(true);
    expect(ignored('.env', 'backend/.env.local')).toBe(false);
  });

  it('honours leading-slash anchoring', () => {
    expect(ignored('/dist', 'dist')).toBe(true);
    expect(ignored('/dist', 'packages/dist')).toBe(false);
    // Trailing slash alone does NOT anchor: matches any dir of that name.
    expect(ignored('dist/', 'dist/bundle.js')).toBe(true);
    expect(ignored('dist/', 'apps/dist/bundle.js')).toBe(true);
    expect(ignored('/dist/', 'apps/dist/bundle.js')).toBe(false);
  });

  it('anchors patterns that contain an inner slash', () => {
    expect(ignored('build/out', 'build/out/a.js')).toBe(true);
    expect(ignored('build/out', 'other/build/out/a.js')).toBe(false);
  });

  it('supports single-segment wildcards', () => {
    expect(ignored('.env.*', '.env.local')).toBe(true);
    expect(ignored('*.log', 'debug.log')).toBe(true);
    expect(ignored('*.log', 'nested/errors.log')).toBe(true);
    expect(ignored('*.log', 'a/b/debug.txt')).toBe(false);
  });

  it('supports double-star across segments', () => {
    expect(ignored('**/logs', 'logs')).toBe(true);
    expect(ignored('**/logs', 'a/b/logs/x.txt')).toBe(true);
    expect(ignored('a/**/b', 'a/b')).toBe(true);
    expect(ignored('a/**/b', 'a/x/y/b')).toBe(true);
    expect(ignored('a/**/b', 'x/a/b')).toBe(false);
  });

  it('supports trailing double-star matching files below the prefix', () => {
    expect(ignored('generated/**', 'generated/src/x.py')).toBe(true);
    expect(ignored('generated/**', 'generated/a/b/c.txt')).toBe(true);
    expect(ignored('generated/**', 'generated')).toBe(false);
    expect(ignored('generated/**', 'src/generated/x.py')).toBe(false);
  });

  it('last matching pattern wins, including negation', () => {
    const content = '*.log\n!important.log';
    expect(ignored(content, 'debug.log')).toBe(true);
    expect(ignored(content, 'important.log')).toBe(false);
  });

  it('directory patterns do not match plain files with the same name', () => {
    expect(ignored('build/', 'build')).toBe(false);
    expect(ignored('build/', 'build/index.js')).toBe(true);
  });

  it('drops comments and blank lines', () => {
    const content = '# node\n\nnode_modules/\n';
    expect(ignored(content, 'node_modules/express/index.js')).toBe(true);
    expect(ignored(content, 'node_modules')).toBe(false);
  });
});
