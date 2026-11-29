import { parse as parseYaml } from 'yaml';
import { readTextFile } from '../../fs/read';
import { parseJsonc } from '../jsonc';
import type { Check, Finding, FileReader, ProjectContext } from '../../types';

const PACKAGE_JSON = /(^|\/)package\.json$/;
const ROOT_PACKAGE = 'package.json';

const LOCKFILES: Array<{ file: string; manager: string }> = [
  { file: 'pnpm-lock.yaml', manager: 'pnpm' },
  { file: 'package-lock.json', manager: 'npm' },
  { file: 'yarn.lock', manager: 'yarn' },
  { file: 'bun.lockb', manager: 'bun' },
  { file: 'bun.lock', manager: 'bun' },
];

const WORKSPACE_TOOLS: Array<{ file: string; tool: string }> = [
  { file: 'pnpm-workspace.yaml', tool: 'pnpm workspaces' },
  { file: 'lerna.json', tool: 'lerna' },
  { file: 'turbo.json', tool: 'turborepo' },
  { file: 'nx.json', tool: 'nx' },
];

interface ParsedPackageJson {
  name?: unknown;
  version?: unknown;
  private?: unknown;
  workspaces?: unknown;
}

function lineOf(content: string, needle: string): number {
  const idx = content.indexOf(needle);
  if (idx < 0) return 1;
  let line = 1;
  for (let i = 0; i < idx; i += 1) {
    if (content.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

/**
 * Minimal glob matcher for workspace patterns: `*` matches one path segment
 * (no slash), `**` matches any number of segments. Leading `!` marks an
 * exclusion pattern.
 */
function globMatches(pattern: string, path: string): boolean {
  const regex = globToRegExp(pattern);
  return regex.test(path);
}

function globToRegExp(pattern: string): RegExp {
  const source = pattern
    .split('/')
    .map((segment) => {
      if (segment === '**') return '(?:[^/]+(?:/[^/]+)*)';
      return segment.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]+');
    })
    .join('/');
  return new RegExp(`^(?:${source})(?:/.*)?$`);
}

async function readPackageJson(
  fs: FileReader,
  file: string,
  maxChars: number,
): Promise<{ value?: ParsedPackageJson; content?: string } | undefined> {
  const content = await readTextFile(fs, file, { maxChars });
  if (content === undefined) return undefined;
  const { value } = parseJsonc(content);
  if (value === undefined) return undefined;
  return { value: value as ParsedPackageJson, content };
}

/** Collects workspace package patterns from every tool DEVLOOM understands. */
async function workspacePatterns(
  ctx: ProjectContext,
  fs: FileReader,
): Promise<{ patterns: string[]; tool: string } | undefined> {
  const root = await readPackageJson(fs, ROOT_PACKAGE, ctx.config.maxReadChars);
  const rootWorkspaces = root?.value?.workspaces;
  if (rootWorkspaces !== undefined) {
    const patterns = normalizeWorkspaces(rootWorkspaces);
    if (patterns.length > 0) return { patterns, tool: 'npm/yarn workspaces' };
  }
  for (const { file, tool } of WORKSPACE_TOOLS) {
    if (!ctx.files.includes(file)) continue;
    if (file === 'pnpm-workspace.yaml') {
      const content = await readTextFile(fs, file, { maxChars: ctx.config.maxReadChars });
      if (content === undefined) continue;
      try {
        const parsed = parseYaml(content) as { packages?: unknown } | null;
        const packages = parsed?.packages;
        if (Array.isArray(packages)) {
          const patterns = packages.filter((p): p is string => typeof p === 'string');
          if (patterns.length > 0) return { patterns, tool };
        }
      } catch {
        // Unreadable workspace file: other checks report the parse failure.
      }
      continue;
    }
    return { patterns: [], tool };
  }
  return undefined;
}

function normalizeWorkspaces(workspaces: unknown): string[] {
  if (Array.isArray(workspaces)) {
    return workspaces.filter((w): w is string => typeof w === 'string');
  }
  if (workspaces !== null && typeof workspaces === 'object') {
    const packages = (workspaces as { packages?: unknown }).packages;
    if (Array.isArray(packages)) {
      return packages.filter((p): p is string => typeof p === 'string');
    }
  }
  return [];
}

/** Dirs (workspace-relative, forward slashes) containing a package.json. */
function packageDirs(ctx: ProjectContext): string[] {
  const dirs = new Set<string>();
  for (const file of ctx.files) {
    if (!PACKAGE_JSON.test(file) || file === ROOT_PACKAGE) continue;
    const dir = file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '';
    dirs.add(dir);
  }
  return [...dirs];
}

/**
 * Monorepo hygiene checks: workspace wiring, package metadata, duplicate
 * names, mixed package managers and accidental root publishing.
 */
export const monorepoChecks: readonly Check[] = [
  {
    id: 'monorepo.workspace-dead',
    run: async (ctx, fs) => {
      const ws = await workspacePatterns(ctx, fs);
      if (ws === undefined) return [];
      const findings: Finding[] = [];
      const dirs = packageDirs(ctx);
      const inclusion = ws.patterns.filter((p) => !p.startsWith('!'));
      const exclusion = ws.patterns.filter((p) => p.startsWith('!')).map((p) => p.slice(1));
      for (const pattern of inclusion) {
        const literal = !pattern.includes('*');
        const matched = dirs.filter(
          (dir) => globMatches(pattern, dir) && !exclusion.some((neg) => globMatches(neg, dir)),
        );
        if (literal) {
          if (matched.includes(pattern)) continue;
          const dirHasFiles = ctx.files.some((f) => f.startsWith(`${pattern}/`));
          findings.push({
            id: 'monorepo.workspace-path-missing',
            severity: 'error',
            category: 'tooling',
            title: dirHasFiles
              ? `Workspace path "${pattern}" has no package.json`
              : `Workspace path "${pattern}" does not exist`,
            detail: dirHasFiles
              ? `The ${ws.tool} configuration lists "${pattern}" as a member, but it contains no package.json, so it is silently ignored.`
              : `The ${ws.tool} configuration lists "${pattern}" as a member, but no such directory exists in the workspace.`,
            file: workspaceConfigFile(ws.tool),
            fix: {
              description: 'Remove the path from the workspace list or add the missing package.',
            },
          });
          continue;
        }
        if (matched.length === 0) {
          findings.push({
            id: 'monorepo.workspace-glob-dead',
            severity: 'warning',
            category: 'tooling',
            title: `Workspace glob "${pattern}" matches no packages`,
            detail: `No directory matched by "${pattern}" contains a package.json. The entry is dead configuration and misleads contributors.`,
            file: workspaceConfigFile(ws.tool),
            fix: {
              description: 'Fix the glob or remove it from the workspace list.',
            },
          });
        }
      }
      return findings;
    },
  },
  {
    id: 'monorepo.package-metadata',
    run: async (ctx, fs) => {
      const ws = await workspacePatterns(ctx, fs);
      if (ws === undefined) return [];
      const findings: Finding[] = [];
      const names = new Map<string, string>();
      for (const file of ctx.files) {
        if (!PACKAGE_JSON.test(file) || file === ROOT_PACKAGE) continue;
        const parsed = await readPackageJson(fs, file, ctx.config.maxReadChars);
        if (parsed?.value === undefined) continue;
        const { name, version } = parsed.value;
        if (typeof name !== 'string' || name === '') {
          findings.push({
            id: 'monorepo.package-metadata-missing',
            severity: 'warning',
            category: 'tooling',
            title: `Package at "${dirOf(file)}" has no name`,
            detail: 'Workspace packages without a name cannot be referenced by their siblings.',
            file,
            line: lineOf(parsed.content ?? '', '{'),
          });
        }
        if (typeof version !== 'string' || version === '') {
          findings.push({
            id: 'monorepo.package-metadata-missing',
            severity: 'hint',
            category: 'tooling',
            title: `Package at "${dirOf(file)}" has no version`,
            detail: 'Versionless packages cannot be published or depended on by version range.',
            file,
            line: lineOf(parsed.content ?? '', '{'),
          });
        }
        if (typeof name === 'string' && name !== '') {
          const first = names.get(name);
          if (first !== undefined && first !== file) {
            findings.push({
              id: 'monorepo.duplicate-package-name',
              severity: 'error',
              category: 'tooling',
              title: `Two workspace packages share the name "${name}"`,
              detail: `"${first}" and "${file}" both declare the package name "${name}"; installs and publishing will resolve to the wrong one.`,
              file,
              line: lineOf(parsed.content ?? '', '"name"'),
            });
          } else {
            names.set(name, file);
          }
        }
      }
      return findings;
    },
  },
  {
    id: 'monorepo.mixed-package-managers',
    run: (ctx) => {
      const nested = ctx.files.filter((f) => {
        const slash = f.includes('/');
        if (!slash) return false;
        return LOCKFILES.some((l) => f === l.file || f.endsWith(`/${l.file}`));
      });
      if (nested.length === 0) return Promise.resolve([]);
      const rootManager = LOCKFILES.find((l) => ctx.files.includes(l.file))?.manager ?? undefined;
      const findings: Finding[] = [];
      for (const file of nested) {
        const manager = LOCKFILES.find(
          (l) => file === l.file || file.endsWith(`/${l.file}`),
        )?.manager;
        if (manager === undefined) continue;
        if (rootManager === undefined) {
          findings.push({
            id: 'monorepo.mixed-package-managers',
            severity: 'warning',
            category: 'tooling',
            title: `Nested lockfile "${file}" without a root lockfile`,
            detail:
              'A lockfile lives inside a workspace package while the workspace root has none. Installs become non-reproducible and tooling picks managers inconsistently.',
            file,
          });
          continue;
        }
        if (manager === rootManager) continue;
        findings.push({
          id: 'monorepo.mixed-package-managers',
          severity: 'warning',
          category: 'tooling',
          title: `Lockfile "${file}" belongs to ${manager}, but the root uses ${rootManager}`,
          detail: `Mixing ${manager} and ${rootManager} inside one monorepo desynchronises dependency resolution. Commit one lockfile type only.`,
          file,
          fix: {
            description: `Remove the nested ${manager} lockfile and manage this package from the workspace root.`,
          },
        });
      }
      return Promise.resolve(findings);
    },
  },
  {
    id: 'monorepo.root-not-private',
    run: async (ctx, fs) => {
      const ws = await workspacePatterns(ctx, fs);
      if (ws === undefined) return [];
      const root = await readPackageJson(fs, ROOT_PACKAGE, ctx.config.maxReadChars);
      if (root?.value === undefined) return [];
      if (root.value.private === true) return [];
      const rootName = typeof root.value.name === 'string' ? root.value.name : 'the workspace root';
      return [
        {
          id: 'monorepo.root-not-private',
          severity: 'warning',
          category: 'security',
          title: 'The monorepo root is not marked private',
          detail: `Publishing "${rootName}" would ship the entire workspace as an empty npm package. Every monorepo root should set "private": true.`,
          file: ROOT_PACKAGE,
          line: lineOf(root.content ?? '', '{'),
          fix: {
            description: 'Mark the root package as private.',
            text: '"private": true',
          },
        },
      ];
    },
  },
];

function dirOf(file: string): string {
  return file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '.';
}

function workspaceConfigFile(tool: string): string {
  if (tool === 'pnpm workspaces') return 'pnpm-workspace.yaml';
  return 'package.json';
}
