import { readTextFile } from '../fs/read';
import type { FileReader, PackageManagerDetection } from '../types';
import { parsePackageJson } from './packageJson';

const PM_NAMES: Record<string, string> = {
  pnpm: 'pnpm',
  npm: 'npm',
  yarn: 'yarn',
  pip: 'pip',
  poetry: 'Poetry',
  uv: 'uv',
  pipenv: 'Pipenv',
};

/** Root-level lockfiles that identify a Node package manager. */
const NODE_LOCKFILES: Array<{ file: string; id: string }> = [
  { file: 'pnpm-lock.yaml', id: 'pnpm' },
  { file: 'package-lock.json', id: 'npm' },
  { file: 'npm-shrinkwrap.json', id: 'npm' },
  { file: 'yarn.lock', id: 'yarn' },
];

/** Root-level files that identify a Python package manager. */
const PY_FILES: Array<{ file: string; id: string }> = [
  { file: 'uv.lock', id: 'uv' },
  { file: 'poetry.lock', id: 'poetry' },
  { file: 'Pipfile.lock', id: 'pipenv' },
  { file: 'Pipfile', id: 'pipenv' },
];

function nameOf(id: string): string {
  return PM_NAMES[id] ?? id;
}

/**
 * Detects package managers from root-level lockfiles and manifest fields.
 * A project can legitimately host both Node and Python package managers.
 *
 * Detection never installs, runs, or modifies anything; it only reads.
 */
export async function detectPackageManagers(
  files: string[],
  fs: FileReader,
  maxReadChars: number,
): Promise<PackageManagerDetection[]> {
  const rootFiles = new Set(files.filter((f) => !f.includes('/')));
  const detections: PackageManagerDetection[] = [];
  const seen = new Map<string, PackageManagerDetection>();

  const add = (id: string, ecosystem: 'node' | 'python', evidence: string[], lockfile?: string) => {
    const existing = seen.get(id);
    if (existing) {
      for (const item of evidence) {
        if (!existing.evidence.includes(item)) existing.evidence.push(item);
      }
      existing.lockfile ??= lockfile;
      return;
    }
    const detection: PackageManagerDetection = {
      id,
      name: nameOf(id),
      ecosystem,
      evidence,
      ...(lockfile === undefined ? {} : { lockfile }),
    };
    seen.set(id, detection);
    detections.push(detection);
  };

  for (const { file, id } of NODE_LOCKFILES) {
    if (rootFiles.has(file)) add(id, 'node', [file], file);
  }

  for (const { file, id } of PY_FILES) {
    if (rootFiles.has(file))
      add(id, 'python', [file], file === 'Pipfile.lock' || file === 'Pipfile' ? undefined : file);
  }

  if (rootFiles.has('requirements.txt')) {
    add('pip', 'python', ['requirements.txt'], 'requirements.txt');
  }

  if (rootFiles.has('package.json')) {
    const pkg = await readTextFile(fs, 'package.json', { maxChars: maxReadChars });
    if (pkg) {
      const parsed = parsePackageJson(pkg);
      if (parsed?.packageManager) {
        const id = parsed.packageManager.split('@')[0];
        if (id in PM_NAMES) add(id, 'node', ['package.json']);
      }
    }
  }

  if (rootFiles.has('pyproject.toml')) {
    const pyproject = await readTextFile(fs, 'pyproject.toml', { maxChars: maxReadChars });
    if (pyproject?.includes('[tool.poetry]')) {
      add('poetry', 'python', ['pyproject.toml']);
    }
  }

  return detections;
}
