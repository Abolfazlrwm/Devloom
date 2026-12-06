import { readTextFile } from '../../fs/read';
import { shellQuote } from '../../shell';
import type { Check, Finding, FileReader, ProjectContext } from '../../types';

const SETTINGS_FILE = /(^|\/)settings\.py$/;
const SETTINGS_DIR = /(^|\/)settings\/[^/]+\.py$/;

const DEBUG_TRUE = /^[ \t]*DEBUG\s*=\s*True\b/m;
const ALLOWED_HOSTS_EMPTY = /^[ \t]*ALLOWED_HOSTS\s*=\s*\[\s*\]/m;
const SECRET_KEY_ENV =
  /^[ \t]*SECRET_KEY\s*=\s*(?:os\.environ|os\.getenv|env\b|Env\b|environ\b|getenv\b)/m;
const SECRET_KEY_DEFINED = /^[ \t]*SECRET_KEY\s*=\s*\S/m;
const SECRET_KEY_LITERAL = /^[ \t]*SECRET_KEY\s*=\s*(?:r)?(['"])(.*?)\1/m;

function isDjango(ctx: ProjectContext): boolean {
  return ctx.detections.frameworks.some((f) => f.id === 'django');
}

function isSettingsFile(file: string): boolean {
  return SETTINGS_FILE.test(file) || SETTINGS_DIR.test(file);
}

/** 1-based line number of a match index inside the file content. */
function lineOf(content: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (content.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function settingsFiles(ctx: ProjectContext): string[] {
  return ctx.files.filter(
    (f) => f.split('/').length <= 4 && isSettingsFile(f) && !f.endsWith('settings/__init__.py'),
  );
}

/**
 * True when any settings file in the project assigns SECRET_KEY. Used to
 * keep split settings layouts (cookiecutter-django: base.py shares config,
 * local/production define the key) from producing "not defined" noise.
 */
async function projectDefinesSecretKey(ctx: ProjectContext, fs: FileReader): Promise<boolean> {
  for (const file of settingsFiles(ctx)) {
    const content = await readTextFile(fs, file, { maxChars: ctx.config.maxReadChars });
    if (content === undefined) continue;
    if (SECRET_KEY_DEFINED.test(content)) return true;
  }
  return false;
}

/**
 * Django checks. Settings files are inspected with regular expressions
 * only; DEVLOOM never imports, executes or modifies Django code.
 */
export const djangoChecks: readonly Check[] = [
  {
    id: 'django.debug-true',
    run: async (ctx, fs) => {
      if (!isDjango(ctx)) return [];
      const findings: Finding[] = [];
      for (const file of settingsFiles(ctx)) {
        const content = await readTextFile(fs, file, { maxChars: ctx.config.maxReadChars });
        if (content === undefined) continue;
        const match = DEBUG_TRUE.exec(content);
        if (match === null) continue;
        findings.push({
          id: 'django.debug-true',
          severity: 'error',
          category: 'security',
          title: 'Django DEBUG mode is enabled',
          detail:
            'DEBUG must be False in production; error pages leak settings, paths and secrets otherwise.',
          file,
          line: lineOf(content, match.index),
          fix: {
            description: 'Disable DEBUG outside local development.',
            text: 'DEBUG = False',
          },
        });
      }
      return findings;
    },
  },
  {
    id: 'django.secret-key-unsafe',
    run: async (ctx, fs) => {
      if (!isDjango(ctx)) return [];
      const findings: Finding[] = [];
      for (const file of settingsFiles(ctx)) {
        const content = await readTextFile(fs, file, { maxChars: ctx.config.maxReadChars });
        if (content === undefined) continue;
        if (SECRET_KEY_ENV.test(content)) continue;
        const match = SECRET_KEY_LITERAL.exec(content);
        if (match !== null) {
          const isEmpty = match[2] === '';
          findings.push({
            id: 'django.secret-key-unsafe',
            severity: 'error',
            category: 'security',
            title: 'Django SECRET_KEY is hardcoded',
            detail: isEmpty
              ? 'SECRET_KEY is set to an empty string, which is insecure.'
              : 'SECRET_KEY is committed as a literal and visible to everyone with repository access.',
            file,
            line: lineOf(content, match.index),
            fix: {
              description: 'Load the SECRET_KEY from the environment instead.',
              text: 'SECRET_KEY = os.environ["SECRET_KEY"]',
            },
          });
          continue;
        }
        if (!SECRET_KEY_DEFINED.test(content)) {
          // Split settings layouts keep the key in one sibling file; warn
          // only when the whole project defines it nowhere.
          if (await projectDefinesSecretKey(ctx, fs)) continue;
          findings.push({
            id: 'django.secret-key-unsafe',
            severity: 'warning',
            category: 'security',
            title: 'Django SECRET_KEY is not defined',
            detail: 'No SECRET_KEY assignment was found in this settings file.',
            file,
            fix: {
              description: 'Define SECRET_KEY from the environment.',
              text: 'SECRET_KEY = os.environ["SECRET_KEY"]',
            },
          });
        }
      }
      return findings;
    },
  },
  {
    id: 'django.allowed-hosts-empty',
    run: async (ctx, fs) => {
      if (!isDjango(ctx)) return [];
      const findings: Finding[] = [];
      for (const file of settingsFiles(ctx)) {
        const content = await readTextFile(fs, file, { maxChars: ctx.config.maxReadChars });
        if (content === undefined) continue;
        const match = ALLOWED_HOSTS_EMPTY.exec(content);
        if (match === null) continue;
        findings.push({
          id: 'django.allowed-hosts-empty',
          severity: 'warning',
          category: 'framework',
          title: 'Django ALLOWED_HOSTS is empty',
          detail: 'With an empty ALLOWED_HOSTS Django rejects every Host header once DEBUG is off.',
          file,
          line: lineOf(content, match.index),
          fix: {
            description: 'List the domains this project serves.',
            text: 'ALLOWED_HOSTS = ["your-domain.example"]',
          },
        });
      }
      return findings;
    },
  },
  {
    id: 'django.migrations-missing',
    run: (ctx) => {
      if (!isDjango(ctx)) return Promise.resolve([]);
      const findings: Finding[] = [];
      for (const file of ctx.files) {
        const base = file.split('/').pop() ?? '';
        if (base !== 'models.py') continue;
        const slash = file.lastIndexOf('/');
        if (slash <= 0) continue;
        const appDir = file.slice(0, slash);
        const appName = appDir.split('/').pop() ?? '';
        if (appName === '') continue;
        const hasMigrations = ctx.files.some((f) => f.startsWith(`${appDir}/migrations/`));
        if (hasMigrations) continue;
        findings.push({
          id: 'django.migrations-missing',
          severity: 'hint',
          category: 'framework',
          title: `App "${appName}" has models but no migrations`,
          detail:
            'Models exist without a migrations folder; the database schema cannot be created.',
          file,
          fix: {
            description: 'Generate the initial migrations for this app.',
            text: `python manage.py makemigrations ${shellQuote(appName)}`,
          },
        });
      }
      return Promise.resolve(findings);
    },
  },
];
