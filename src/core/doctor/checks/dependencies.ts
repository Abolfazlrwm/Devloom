import { parsePackageJson } from '../../analyzer/packageJson';
import { readTextFile } from '../../fs/read';
import type { Check, Finding, FileReader, ProjectContext } from '../../types';

const NODE_LOCKFILES = ['pnpm-lock.yaml', 'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock'];
const PY_SOURCES = ['poetry.lock', 'uv.lock', 'Pipfile', 'requirements.txt'];

function rootFiles(ctx: ProjectContext): Set<string> {
  return new Set(ctx.files.filter((f) => !f.includes('/')));
}

function installCommand(pm: string | undefined, hasLockfile: boolean): string {
  switch (pm) {
    case 'pnpm':
      return 'pnpm install';
    case 'yarn':
      return 'yarn install';
    case 'npm':
      return hasLockfile ? 'npm ci' : 'npm install';
    default:
      return hasLockfile ? 'npm ci' : 'npm install';
  }
}

async function readPackageJsonSummary(
  ctx: ProjectContext,
  fs: FileReader,
): Promise<ReturnType<typeof parsePackageJson>> {
  const text = await readTextFile(fs, 'package.json', { maxChars: ctx.config.maxReadChars });
  return text === undefined ? undefined : parsePackageJson(text);
}

/**
 * Dependency and lockfile checks for Node and Python projects.
 * All checks are read-only; fixes are copyable commands only.
 */
export const dependencyChecks: readonly Check[] = [
  {
    id: 'deps.package-json-invalid',
    run: async (ctx, fs) => {
      if (!rootFiles(ctx).has('package.json')) return [];
      const text = await readTextFile(fs, 'package.json', { maxChars: ctx.config.maxReadChars });
      if (text === undefined) return [];
      if (parsePackageJson(text) !== undefined) return [];
      const finding: Finding = {
        id: 'deps.package-json-invalid',
        severity: 'error',
        category: 'dependencies',
        title: 'package.json is not valid JSON',
        detail: 'Dependency resolution and tooling will fail until the manifest parses again.',
        file: 'package.json',
        fix: {
          description: 'Fix the JSON syntax error in package.json.',
          text: `node -e "JSON.parse(require('fs').readFileSync('package.json','utf8'))"`,
        },
      };
      return [finding];
    },
  },
  {
    id: 'deps.node-modules-missing',
    run: async (ctx, fs) => {
      const root = rootFiles(ctx);
      if (!root.has('package.json')) return [];
      const nodePms = ctx.detections.packageManagers.filter((pm) => pm.ecosystem === 'node');
      const lockfile = nodePms.find((pm) => pm.lockfile !== undefined)?.lockfile;
      if (lockfile === undefined) return [];
      if (await fs.exists('node_modules')) return [];
      const pm = nodePms[0]?.id;
      const finding: Finding = {
        id: 'deps.node-modules-missing',
        severity: 'error',
        category: 'dependencies',
        title: 'Dependencies are not installed',
        detail: `${lockfile} is present but node_modules is missing, so the project cannot run.`,
        file: lockfile,
        fix: {
          description: `Install dependencies with ${pm ?? 'npm'}.`,
          text: installCommand(pm, true),
        },
      };
      return [finding];
    },
  },
  {
    id: 'deps.no-lockfile',
    run: async (ctx, fs) => {
      const root = rootFiles(ctx);
      if (!root.has('package.json')) return [];
      if (NODE_LOCKFILES.some((f) => root.has(f))) return [];
      const summary = await readPackageJsonSummary(ctx, fs);
      const fieldPm = summary?.packageManager?.split('@')[0];
      const pm = fieldPm ?? 'pnpm';
      const finding: Finding = {
        id: 'deps.no-lockfile',
        severity: 'warning',
        category: 'dependencies',
        title: 'Dependencies are not locked',
        detail:
          'package.json exists without a lockfile, so installs are not reproducible across machines and CI.',
        file: 'package.json',
        fix: {
          description: `Generate and commit a lockfile with ${pm}.`,
          text: installCommand(pm, false),
        },
      };
      return [finding];
    },
  },
  {
    id: 'deps.multiple-lockfiles',
    run: async (ctx, fs) => {
      const root = rootFiles(ctx);
      const present = NODE_LOCKFILES.filter((f) => root.has(f));
      if (present.length <= 1) return [];
      const summary = await readPackageJsonSummary(ctx, fs);
      const fieldPm = summary?.packageManager?.split('@')[0];
      const preferred =
        present.find(
          (f) => f === `${fieldPm}-lock.yaml` || (fieldPm === 'npm' && f === 'package-lock.json'),
        ) ?? present[0];
      const toRemove = present.filter((f) => f !== preferred);
      const finding: Finding = {
        id: 'deps.multiple-lockfiles',
        severity: 'error',
        category: 'dependencies',
        title: 'Multiple Node lockfiles found',
        detail: `Found ${present.join(', ')}. Different tools will resolve different dependency trees.`,
        file: preferred,
        fix: {
          description: `Keep ${preferred} and remove the others.`,
          text: `Remove: ${toRemove.join(', ')}`,
        },
      };
      return [finding];
    },
  },
  {
    id: 'deps.pm-mismatch',
    run: async (ctx, fs) => {
      const root = rootFiles(ctx);
      if (!root.has('package.json')) return [];
      const summary = await readPackageJsonSummary(ctx, fs);
      const fieldPm = summary?.packageManager?.split('@')[0];
      if (fieldPm === undefined) return [];
      const lockfilePm = ctx.detections.packageManagers.find(
        (pm) => pm.ecosystem === 'node' && pm.lockfile !== undefined,
      );
      if (lockfilePm === undefined || lockfilePm.id === fieldPm) return [];
      const finding: Finding = {
        id: 'deps.pm-mismatch',
        severity: 'warning',
        category: 'dependencies',
        title: 'packageManager field does not match the lockfile',
        detail: `package.json declares ${fieldPm} but ${lockfilePm.lockfile} belongs to ${lockfilePm.name}.`,
        file: 'package.json',
        fix: {
          description: `Align the packageManager field with ${lockfilePm.name}.`,
          text: `"packageManager": "${lockfilePm.id}@<version>"`,
        },
      };
      return [finding];
    },
  },
  {
    id: 'deps.python-multiple-sources',
    run: (ctx) => {
      const root = rootFiles(ctx);
      const present = PY_SOURCES.filter((f) => root.has(f));
      if (present.length <= 1) return Promise.resolve([]);
      const preferred = present.includes('uv.lock')
        ? 'uv.lock'
        : present.includes('poetry.lock')
          ? 'poetry.lock'
          : present[0];
      const finding: Finding = {
        id: 'deps.python-multiple-sources',
        severity: 'warning',
        category: 'dependencies',
        title: 'Multiple Python dependency sources',
        detail: `Found ${present.join(', ')}. Tools may install different package sets.`,
        file: preferred,
        fix: {
          description: `Consolidate dependencies into ${preferred} and remove the others.`,
        },
      };
      return Promise.resolve([finding]);
    },
  },
];
