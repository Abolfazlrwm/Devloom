import { gitignoreCoversEnv, parseEnvKeyNames } from '../envKeys';
import { appendIgnoreBlock, appendEnvKeys } from '../ignoreFix';
import { readTextFile } from '../../fs/read';
import type { Check, Finding, ProjectContext } from '../../types';

function rootFiles(ctx: ProjectContext): Set<string> {
  return new Set(ctx.files.filter((f) => !f.includes('/')));
}

/**
 * Environment checks: .env hygiene and python virtual environments.
 *
 * SECURITY: these checks read .env files only to extract KEY NAMES. Values
 * are never read into findings, and content checks are skipped entirely in
 * untrusted workspaces.
 */
export const environmentChecks: readonly Check[] = [
  {
    id: 'env.gitignore-env',
    run: async (ctx, fs) => {
      const root = rootFiles(ctx);
      if (!root.has('.env')) return [];
      const gitignore = await readTextFile(fs, '.gitignore', { maxChars: ctx.config.maxReadChars });
      if (gitignore !== undefined && gitignoreCoversEnv(gitignore)) return [];
      const missingGitignore = gitignore === undefined;
      const finding: Finding = {
        id: 'env.gitignore-env',
        severity: 'error',
        category: 'security',
        title: '.env is not ignored by git',
        detail: missingGitignore
          ? 'A .env file exists without a .gitignore, so secrets can be committed accidentally.'
          : '.env exists but .gitignore does not ignore it, so secrets can be committed accidentally.',
        file: '.gitignore',
        fix: {
          description: 'Ignore .env in git.',
          text: missingGitignore
            ? 'Create .gitignore containing:\n.env'
            : 'Add to .gitignore:\n.env',
          preview: {
            file: '.gitignore',
            before: gitignore ?? '',
            after:
              gitignore === undefined
                ? '.env\n'
                : appendIgnoreBlock(gitignore, 'DEVLOOM: keep .env out of git', '.env\n'),
            language: 'ignore',
          },
        },
      };
      return [finding];
    },
  },
  {
    id: 'env.example-missing',
    run: async (ctx, fs) => {
      if (!ctx.trusted) return [];
      const root = rootFiles(ctx);
      if (!root.has('.env') || root.has('.env.example')) return [];
      const content = await readTextFile(fs, '.env', { maxChars: ctx.config.maxReadChars });
      const keys = content === undefined ? [] : parseEnvKeyNames(content);
      const template = keys.length > 0 ? `${keys.map((k) => `${k}=`).join('\n')}\n` : '';
      const finding: Finding = {
        id: 'env.example-missing',
        severity: 'warning',
        category: 'environment',
        title: 'No .env.example next to .env',
        detail:
          'A .env.example documents the required variable names for teammates and CI without leaking secrets.',
        file: '.env',
        fix: {
          description: 'Create .env.example listing the variable names (no values).',
          ...(template === '' ? {} : { text: template }),
          ...(template === ''
            ? {}
            : {
                preview: {
                  file: '.env.example',
                  before: '',
                  after: template,
                  language: 'ini',
                },
              }),
        },
      };
      return [finding];
    },
  },
  {
    id: 'env.example-out-of-sync',
    run: async (ctx, fs) => {
      if (!ctx.trusted) return [];
      const root = rootFiles(ctx);
      if (!root.has('.env') || !root.has('.env.example')) return [];
      const envContent = await readTextFile(fs, '.env', { maxChars: ctx.config.maxReadChars });
      const exampleContent = await readTextFile(fs, '.env.example', {
        maxChars: ctx.config.maxReadChars,
      });
      if (envContent === undefined || exampleContent === undefined) return [];
      const envKeys = parseEnvKeyNames(envContent);
      const exampleKeys = parseEnvKeyNames(exampleContent);
      const missingInExample = envKeys.filter((k) => !exampleKeys.includes(k));
      const missingInEnv = exampleKeys.filter((k) => !envKeys.includes(k));
      if (missingInExample.length === 0 && missingInEnv.length === 0) return [];
      const parts: string[] = [];
      if (missingInExample.length > 0) {
        parts.push(`In .env but not in .env.example: ${missingInExample.join(', ')}`);
      }
      if (missingInEnv.length > 0) {
        parts.push(`In .env.example but not in .env: ${missingInEnv.join(', ')}`);
      }
      const finding: Finding = {
        id: 'env.example-out-of-sync',
        severity: 'warning',
        category: 'environment',
        title: '.env.example is out of sync with .env',
        detail: parts.join('. '),
        file: '.env.example',
        fix: {
          description: 'Align .env.example with the current variable names.',
          ...(missingInExample.length > 0
            ? { text: `${missingInExample.map((k) => `${k}=`).join('\n')}\n` }
            : {}),
          ...(missingInExample.length > 0
            ? {
                preview: {
                  file: '.env.example',
                  before: exampleContent,
                  after: appendEnvKeys(exampleContent, missingInExample),
                  language: 'ini',
                },
              }
            : {}),
        },
      };
      return [finding];
    },
  },
  {
    id: 'env.venv-missing',
    run: async (ctx, fs) => {
      const isPython = ctx.detections.languages.some((l) => l.id === 'python' && l.supported);
      if (!isPython) return [];
      const root = rootFiles(ctx);
      const hasDeps =
        root.has('requirements.txt') ||
        root.has('pyproject.toml') ||
        root.has('Pipfile') ||
        root.has('poetry.lock') ||
        root.has('uv.lock');
      if (!hasDeps) return [];
      if ((await fs.exists('venv')) || (await fs.exists('.venv'))) return [];
      const pyPm = ctx.detections.packageManagers.find((pm) => pm.ecosystem === 'python');
      const install =
        pyPm?.id === 'poetry'
          ? 'poetry install'
          : pyPm?.id === 'uv'
            ? 'uv sync'
            : pyPm?.id === 'pipenv'
              ? 'pipenv install'
              : 'pip install -r requirements.txt';
      const finding: Finding = {
        id: 'env.venv-missing',
        severity: 'info',
        category: 'environment',
        title: 'No Python virtual environment detected',
        detail:
          'Dependencies look present without an isolated environment; system-wide installs are hard to reproduce.',
        fix: {
          description: 'Create a virtual environment and install dependencies inside it.',
          text: `python -m venv .venv\n# Linux/macOS: source .venv/bin/activate\n# Windows: .venv\\Scripts\\activate\n${install}`,
        },
      };
      return [finding];
    },
  },
];
