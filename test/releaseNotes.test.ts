import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const script = join(process.cwd(), 'scripts', 'release-notes.mjs');
const root = mkdtempSync(join(tmpdir(), 'devloom-release-'));

const CHANGELOG = [
  '# Changelog',
  '',
  '## [Unreleased]',
  '',
  '## [1.2.0] — Title — 2026-01-02',
  '',
  'Intro.',
  '',
  '### Fixed',
  '',
  '- a fix',
  '',
  '## [1.1.0] — 2025-12-01',
  '',
  '- older',
  '',
  '[1.2.0]: https://example.invalid/compare/v1.1.0...v1.2.0',
  '',
].join('\r\n');

function run(tag: string | undefined, version = '1.2.0', changelog = CHANGELOG) {
  writeFileSync(join(root, 'package.json'), JSON.stringify({ version }));
  writeFileSync(join(root, 'CHANGELOG.md'), changelog);
  const args = tag === undefined ? [script] : [script, tag];
  return spawnSync(process.execPath, args, {
    encoding: 'utf8',
    env: { ...process.env, DEVLOOM_RELEASE_ROOT: root },
  });
}

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('scripts/release-notes.mjs', () => {
  it('prints exactly the section of the tagged version', () => {
    const result = run('v1.2.0');
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('Intro.\n\n### Fixed\n\n- a fix\n');
  });

  it('stops at the link-reference block for the last section', () => {
    const result = run('v1.1.0', '1.1.0');
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('- older\n');
  });

  it('refuses a tag that does not match package.json', () => {
    const result = run('v1.2.1');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('does not match package.json version 1.2.0');
  });

  it('refuses a version without a CHANGELOG section', () => {
    const result = run('v9.9.9', '9.9.9');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('no "## [9.9.9]" section');
  });

  it('rejects malformed or missing tags', () => {
    expect(run(undefined).status).toBe(1);
    expect(run('1.2.0').status).toBe(1);
  });

  it('does not confuse 1.2.0 with 1.2.0x or 1x2x0', () => {
    const changelog = CHANGELOG.replace('## [1.2.0]', '## [1.2.01]');
    expect(run('v1.2.0', '1.2.0', changelog).status).toBe(1);
  });
});
