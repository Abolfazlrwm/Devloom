import { parsePackageJson } from '../../analyzer/packageJson';
import { readTextFile } from '../../fs/read';
import { shellQuote } from '../../shell';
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
function lineOf(content: string, needle: string): number | undefined {
  const idx = content.indexOf(needle);
  if (idx < 0) return undefined;
  let line = 1;
  for (let i = 0; i < idx; i += 1) {
    if (content.charCodeAt(i) === 10) line += 1;
  }
  return line;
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
  {
    id: 'deps.requirements-unpinned',
    run: async (ctx, fs) => {
      if (!ctx.files.includes('requirements.txt')) return [];
      const content = await readTextFile(fs, 'requirements.txt', {
        maxChars: ctx.config.maxReadChars,
      });
      if (content === undefined) return [];
      const unpinned: Array<{ name: string; line: number }> = [];
      const lines = content.split(/\r?\n/);
      let continuation = false;
      for (let i = 0; i < lines.length; i += 1) {
        const raw = lines[i];
        if (continuation) {
          continuation = raw.trimEnd().endsWith('\\');
          continue;
        }
        continuation = raw.trimEnd().endsWith('\\');
        const line = raw.split('#')[0].trim();
        if (line === '' || line.startsWith('-')) continue;
        const base = line.split(';')[0].trim();
        if (base.includes('://')) continue;
        const match = /^([A-Za-z0-9._-]+)(\[[^\]]*\])?\s*(.*)$/.exec(base);
        if (match === null) continue;
        const name = match[1];
        const constraint = match[3].trim();
        if (constraint === '') unpinned.push({ name, line: i + 1 });
      }
      if (unpinned.length === 0) return [];
      const first = unpinned[0];
      const preview = unpinned
        .slice(0, 5)
        .map((u) => u.name)
        .join(', ');
      const finding: Finding = {
        id: 'deps.requirements-unpinned',
        severity: 'warning',
        category: 'dependencies',
        title: `${unpinned.length} requirement${unpinned.length === 1 ? ' is' : 's are'} unpinned in requirements.txt`,
        detail: `Unpinned requirements (${preview}${unpinned.length > 5 ? ', ...' : ''}) float with every install: a fresh pip install can pull a breaking release, and CI stops reproducing the environment you tested locally. First offender: line ${first.line} ("${first.name}").`,
        file: 'requirements.txt',
        line: first.line,
        fix: {
          description: 'Pin every requirement to an exact version.',
          text: 'python -m pip freeze > requirements.txt',
        },
      };
      return [finding];
    },
  },
  {
    id: 'deps.non-registry-deps',
    run: async (ctx, fs) => {
      if (!ctx.files.includes('package.json')) return [];
      const raw = await readTextFile(fs, 'package.json', { maxChars: ctx.config.maxReadChars });
      if (raw === undefined) return [];
      const summary = parsePackageJson(raw);
      if (summary === undefined) return [];
      const NON_REGISTRY = /^(?:git[@+:]|github:|https?:\/\/|file:|link:)|^(?:latest|next)$/;
      const offenders: Array<{ name: string; spec: string; section: string }> = [];
      for (const section of ['dependencies', 'devDependencies'] as const) {
        for (const [name, spec] of Object.entries(summary[section])) {
          if (NON_REGISTRY.test(spec.trim())) offenders.push({ name, spec, section });
        }
      }
      if (offenders.length === 0) return [];
      const first = offenders[0];
      const preview = offenders
        .slice(0, 5)
        .map((o) => `${o.name}@${o.spec}`)
        .join(', ');
      const firstLine = lineOf(raw, `"${first.name}"`);
      const finding: Finding = {
        id: 'deps.non-registry-deps',
        severity: 'info',
        category: 'dependencies',
        title: `${offenders.length} dependenc${offenders.length === 1 ? 'y is' : 'ies are'} installed off the registry`,
        detail: `${preview}${offenders.length > 5 ? ', ...' : ''} — git refs, tarball URLs and moving dist-tags like "latest" bypass the registry: lockfiles cannot pin them, installs stop being reproducible, and a force-push on the source repository silently changes your dependency tree.`,
        file: 'package.json',
        ...(firstLine === undefined ? {} : { line: firstLine }),
        fix: {
          description: 'Pin them to registry versions — or a full commit SHA for git deps.',
          text: `npm pkg set ${shellQuote(`${first.section}.${first.name}=<exact version or ^range>`)}`,
        },
      };
      return [finding];
    },
  },
];
