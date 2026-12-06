import { parseGitignore, isGitIgnored, type GitignorePattern } from '../gitignore';
import { appendIgnoreBlock } from '../ignoreFix';
import { readTextFile } from '../../fs/read';
import { shellQuote } from '../../shell';
import type { Check, Finding, FileReader, ProjectContext } from '../../types';

/**
 * VCS hygiene checks: the .gitignore side of workspace health. All checks
 * read .gitignore only; DEVLOOM never invokes git itself.
 */

/** Env-file variants that are committed templates by convention, not secrets. */
const SAFE_ENV_SUFFIXES = new Set(['example', 'sample', 'template', 'default', 'dist']);

/** `.env`, `.env.local`, … but not `.env.example`. */
const ENV_FILE = /(?:^|\/)\.env(?:\.([^/]+))?$/;

const JUNK_FILES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);

const DEPENDENCY_DIRS: Array<{ dir: string; label: string }> = [
  { dir: 'node_modules', label: 'node_modules' },
  { dir: 'venv', label: 'venv' },
  { dir: '.venv', label: '.venv' },
];

const LOCKFILES = [
  'pnpm-lock.yaml',
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'bun.lockb',
  'bun.lock',
  'deno.lock',
  'poetry.lock',
  'uv.lock',
  'Pipfile.lock',
  'composer.lock',
  'Gemfile.lock',
  'Cargo.lock',
];

/** Rebuilds .gitignore without the rules that ignore `file` (comments and negations kept). */
function gitignoreWithoutLockfileRules(raw: string, file: string): string {
  return raw
    .split(/\r?\n/)
    .filter((line) => {
      const hash = line.indexOf('#');
      const code = (hash >= 0 ? line.slice(0, hash) : line).trim();
      if (code === '' || code.startsWith('!')) return true;
      return !isGitIgnored(parseGitignore(code), file);
    })
    .join('\n');
}

function rootFiles(ctx: ProjectContext): Set<string> {
  return new Set(ctx.files.filter((f) => !f.includes('/')));
}

/**
 * Env-style files whose contents are usually secrets. The bare root `.env`
 * is owned by `env.gitignore-env`; this module covers variants and nested
 * files.
 */
function riskyEnvFiles(ctx: ProjectContext): string[] {
  return ctx.files.filter((file) => {
    if (file === '.env') return false;
    const match = ENV_FILE.exec(file);
    if (match === null) return false;
    const suffix = match[1];
    return suffix === undefined || !SAFE_ENV_SUFFIXES.has(suffix);
  });
}

function isProjectShaped(ctx: ProjectContext): boolean {
  const root = rootFiles(ctx);
  if (
    root.has('package.json') ||
    root.has('requirements.txt') ||
    root.has('pyproject.toml') ||
    root.has('Pipfile') ||
    root.has('setup.py')
  ) {
    return true;
  }
  return riskyEnvFiles(ctx).length > 0;
}

async function loadGitignore(
  fs: FileReader,
  ctx: ProjectContext,
): Promise<{ raw: string; patterns: GitignorePattern[] } | undefined> {
  const content = await readTextFile(fs, '.gitignore', { maxChars: ctx.config.maxReadChars });
  if (content === undefined) return undefined;
  const patterns = parseGitignore(content);
  return { raw: content, patterns };
}

/**
 * The gitignore loader returns both the raw text (for copy-only previews)
 * and the parsed patterns (for matching).
 */

export const vcsChecks: readonly Check[] = [
  {
    id: 'vcs.gitignore-missing',
    run: (ctx) => {
      if (ctx.files.includes('.gitignore')) return Promise.resolve([]);
      if (!isProjectShaped(ctx)) return Promise.resolve([]);
      const recommended = [
        ...(ctx.detections.languages.some((l) => l.id === 'javascript' || l.id === 'typescript')
          ? ['node_modules/', 'dist/', 'build/']
          : []),
        ...(ctx.detections.languages.some((l) => l.id === 'python')
          ? ['__pycache__/', '.venv/', 'venv/', '*.pyc']
          : []),
        '.env',
        '.DS_Store',
      ].join('\n');
      const finding: Finding = {
        id: 'vcs.gitignore-missing',
        severity: 'warning',
        category: 'vcs',
        title: 'No .gitignore in the workspace root',
        detail:
          'The project looks like source code but has no root .gitignore. Dependency folders, environment files and editor junk tend to get committed by accident.',
        file: '.gitignore',
        fix: {
          description: 'Create a .gitignore suited to the detected stack.',
          text: recommended,
          preview: {
            file: '.gitignore',
            before: '',
            after: `${recommended}\n`,
            language: 'ignore',
          },
        },
      };
      return Promise.resolve([finding]);
    },
  },
  {
    id: 'vcs.env-not-ignored',
    run: async (ctx, fs) => {
      const envFiles = riskyEnvFiles(ctx);
      if (envFiles.length === 0) return [];
      const patterns = await loadGitignore(fs, ctx);
      const findings: Finding[] = [];
      for (const file of envFiles) {
        if (patterns !== undefined && isGitIgnored(patterns.patterns, file)) continue;
        const hasGitignore = patterns !== undefined;
        const envBlock = '.env*\n!.env.example\n';
        findings.push({
          id: 'vcs.env-not-ignored',
          severity: 'error',
          category: 'security',
          title: `"${file}" holds secrets but is not ignored`,
          detail: hasGitignore
            ? 'The file exists in the workspace and .gitignore does not cover it, so a plain `git add .` would commit its contents to history.'
            : 'The file exists in a workspace without a .gitignore, so a plain `git add .` would commit its contents to history.',
          file,
          fix: {
            description: 'Ignore every env variant, then rotate any secret already committed.',
            text: '.env*\n!.env.example',
            preview: {
              file: '.gitignore',
              before: patterns?.raw ?? '',
              after: hasGitignore
                ? appendIgnoreBlock(patterns.raw, 'DEVLOOM: keep env files out of git', envBlock)
                : envBlock,
              language: 'ignore',
            },
          },
        });
      }
      return findings;
    },
  },
  {
    id: 'vcs.dependencies-dir-not-ignored',
    run: async (ctx, fs) => {
      if (!ctx.files.includes('.gitignore')) return [];
      const patterns = await loadGitignore(fs, ctx);
      if (patterns === undefined) return [];
      const findings: Finding[] = [];
      for (const { dir, label } of DEPENDENCY_DIRS) {
        if (!(await fs.exists(dir))) continue;
        // Probe one child so directory patterns (`node_modules/`) match too.
        if (isGitIgnored(patterns.patterns, `${dir}/probe`)) continue;
        findings.push({
          id: 'vcs.dependencies-dir-not-ignored',
          severity: 'warning',
          category: 'vcs',
          title: `${label} exists but .gitignore does not ignore it`,
          detail: `The ${label} folder is present in the workspace and no .gitignore rule covers it. Committing it bloats the repository and leaks the exact dependency tree.`,
          file: '.gitignore',
          fix: {
            description: `Ignore ${label}.`,
            text: `${label}/`,
            preview: {
              file: '.gitignore',
              before: patterns.raw,
              after: appendIgnoreBlock(
                patterns.raw,
                'DEVLOOM: dependencies stay out of git',
                `${label}/\n`,
              ),
              language: 'ignore',
            },
          },
        });
      }
      return findings;
    },
  },
  {
    id: 'vcs.os-junk-tracked',
    run: (ctx) => {
      const junk = ctx.files.filter((f) => JUNK_FILES.has(f.split('/').pop() ?? ''));
      const findings: Finding[] = junk.map((file) => ({
        id: 'vcs.os-junk-tracked',
        severity: 'hint',
        category: 'vcs',
        title: `OS junk file "${file}" is tracked`,
        detail:
          'Operating-system metadata (Finder/Windows Explorer artifacts) carries no project value and adds noisy commits for every contributor.',
        file,
        fix: {
          description: 'Delete the file and ignore its kind.',
          text: file.split('/').pop() ?? file,
        },
      }));
      return Promise.resolve(findings);
    },
  },
  {
    id: 'vcs.lockfile-ignored',
    run: async (ctx, fs) => {
      const present = ctx.files.filter((f) => LOCKFILES.includes(f.split('/').pop() ?? ''));
      if (present.length === 0) return [];
      const patterns = await loadGitignore(fs, ctx);
      if (patterns === undefined) return [];
      const findings: Finding[] = [];
      for (const file of present) {
        if (!isGitIgnored(patterns.patterns, file)) continue;
        const cleaned = gitignoreWithoutLockfileRules(patterns.raw, file);
        findings.push({
          id: 'vcs.lockfile-ignored',
          severity: 'warning',
          category: 'vcs',
          title: `"${file}" is ignored by .gitignore`,
          detail:
            'A lockfile is the reproducibility contract of a project: it freezes the exact dependency tree for every install, CI run and teammate. Ignoring it makes builds non-deterministic — two installs of the same manifest can pull different trees and behave differently.',
          file,
          fix: {
            description: `Remove the ignore rule so ${file} gets committed.`,
            text: `git check-ignore -v -- ${shellQuote(file)}   # find the rule, delete it, then: git add -- ${shellQuote(file)}`,
            preview: {
              file: '.gitignore',
              before: patterns.raw,
              after: cleaned,
              language: 'ignore',
            },
          },
        });
      }
      return findings;
    },
  },
];
