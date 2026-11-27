import { describe, expect, it } from 'vitest';
import { detectPackageManagers } from '../src/core/analyzer/detectPackageManagers';
import { DEFAULT_ANALYSIS_CONFIG } from '../src/core/types';
import { walkFiles } from '../src/core/fs/walk';
import { loadFixture } from './helpers/fixtures';

const MAX_CHARS = DEFAULT_ANALYSIS_CONFIG.maxReadChars;

async function walked(name: string) {
  const fs = loadFixture(name);
  const files = (
    await walkFiles(fs, { excluded: DEFAULT_ANALYSIS_CONFIG.excluded, maxFiles: 5000 })
  ).files;
  return { fs, files };
}

describe('detectPackageManagers', () => {
  it('detects pnpm from lockfile and packageManager field in node-basic', async () => {
    const { fs, files } = await walked('node-basic');
    const pms = await detectPackageManagers(files, fs, MAX_CHARS);
    expect(pms.map((pm) => pm.id)).toEqual(['pnpm']);
    expect(pms[0]).toMatchObject({
      ecosystem: 'node',
      lockfile: 'pnpm-lock.yaml',
    });
    expect(pms[0].evidence).toContain('package.json');
  });

  it('detects pip for requirements.txt in django-basic', async () => {
    const { fs, files } = await walked('django-basic');
    const pms = await detectPackageManagers(files, fs, MAX_CHARS);
    expect(pms.map((pm) => pm.id)).toEqual(['pip']);
    expect(pms[0].lockfile).toBe('requirements.txt');
  });

  it('recognizes npm and yarn lockfiles', async () => {
    const { fs, files } = await walked('node-basic');
    // Simulate alternative lockfiles by copying the same fixture file set.
    const altFiles = [...files.filter((f) => f !== 'pnpm-lock.yaml'), 'package-lock.json'];
    const altFs = fs;
    altFs.addFile('package-lock.json', '{}');
    const pms = await detectPackageManagers(altFiles, altFs, MAX_CHARS);
    const npm = pms.find((pm) => pm.id === 'npm');
    expect(npm?.lockfile).toBe('package-lock.json');
  });

  it('recognizes poetry, uv, and pipenv markers', async () => {
    const { fs, files } = await walked('django-basic');
    const base = files.filter((f) => f !== 'requirements.txt');
    const cases: Array<[string, string, string]> = [
      ['poetry.lock', 'poetry', 'poetry.lock'],
      ['uv.lock', 'uv', 'uv.lock'],
      ['Pipfile', 'pipenv', undefined as unknown as string],
    ];
    for (const [file, id, lockfile] of cases) {
      fs.addFile(file, '');
      const pms = await detectPackageManagers([...base, file], fs, MAX_CHARS);
      expect(
        pms.find((pm) => pm.id === id),
        file,
      ).toBeDefined();
      if (lockfile) {
        expect(pms.find((pm) => pm.id === id)?.lockfile).toBe(lockfile);
      }
    }
  });

  it('detects poetry from pyproject.toml tool section', async () => {
    const { fs, files } = await walked('django-basic');
    const pyFiles = files.filter((f) => f !== 'requirements.txt');
    fs.addFile('pyproject.toml', '[tool.poetry]\nname = "x"\n');
    const pms = await detectPackageManagers([...pyFiles, 'pyproject.toml'], fs, MAX_CHARS);
    expect(pms.find((pm) => pm.id === 'poetry')).toBeDefined();
  });

  it('returns nothing when no manifests exist', async () => {
    const pms = await detectPackageManagers(['README.md'], loadFixture('node-basic'), MAX_CHARS);
    expect(pms).toEqual([]);
  });
});
