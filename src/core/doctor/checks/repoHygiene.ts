import { readTextFile } from '../../fs/read';
import { parseJsonc } from '../jsonc';
import type { Check, Finding, ProjectContext } from '../../types';

/**
 * Repository hygiene checks: the metadata every healthy project carries.
 * These checks inspect root file names and package.json only.
 */

const README = /^readme(?:\.|$)/i;
const LICENSE = /^(?:licen[cs]e|copying|unlicen[cs]e)(?:\.|$)/i;

function rootFiles(ctx: ProjectContext): Set<string> {
  return new Set(ctx.files.filter((f) => !f.includes('/')));
}

function isProjectShaped(ctx: ProjectContext): boolean {
  const root = rootFiles(ctx);
  return (
    root.has('package.json') ||
    root.has('requirements.txt') ||
    root.has('pyproject.toml') ||
    root.has('Pipfile') ||
    root.has('setup.py')
  );
}

export const repoHygieneChecks: readonly Check[] = [
  {
    id: 'repo.readme-missing',
    run: (ctx) => {
      if (!isProjectShaped(ctx)) return Promise.resolve([]);
      const hasReadme = [...rootFiles(ctx)].some((f) => README.test(f));
      if (hasReadme) return Promise.resolve([]);
      const finding: Finding = {
        id: 'repo.readme-missing',
        severity: 'warning',
        category: 'tooling',
        title: 'No README in the workspace root',
        detail:
          'The project has no README. New contributors (and future you) have no entry point for setup, usage and conventions.',
        fix: {
          description: 'Add a README.md describing what the project does and how to run it.',
        },
      };
      return Promise.resolve([finding]);
    },
  },
  {
    id: 'repo.license-missing',
    run: (ctx) => {
      if (!isProjectShaped(ctx)) return Promise.resolve([]);
      const hasLicense = [...rootFiles(ctx)].some((f) => LICENSE.test(f));
      if (hasLicense) return Promise.resolve([]);
      const pkgDeclared = ctx.files.includes('package.json');
      const finding: Finding = {
        id: 'repo.license-missing',
        severity: 'hint',
        category: 'tooling',
        title: 'No license file in the workspace root',
        detail: pkgDeclared
          ? 'No LICENSE file was found. Without one, the package is "all rights reserved" by default and legally unusable by others, regardless of what package.json says.'
          : 'No LICENSE file was found. Without one, the code is "all rights reserved" by default and nobody else may legally use it.',
        fix: {
          description: 'Pick a license (choosealicense.com) and commit it as LICENSE.',
        },
      };
      return Promise.resolve([finding]);
    },
  },
  {
    id: 'repo.editorconfig-missing',
    run: (ctx) => {
      if (!isProjectShaped(ctx)) return Promise.resolve([]);
      if (ctx.files.includes('.editorconfig')) return Promise.resolve([]);
      const starter = [
        'root = true',
        '',
        '[*]',
        'charset = utf-8',
        'end_of_line = lf',
        'insert_final_newline = true',
        'trim_trailing_whitespace = true',
        ...(ctx.detections.languages.some((l) => l.id === 'python')
          ? ['', '[*.py]', 'indent_style = space', 'indent_size = 4']
          : []),
        ...(ctx.detections.languages.some((l) => l.id === 'javascript' || l.id === 'typescript')
          ? ['', '[*.{js,ts,json,yml,yaml}]', 'indent_style = space', 'indent_size = 2']
          : []),
      ].join('\n');
      const finding: Finding = {
        id: 'repo.editorconfig-missing',
        severity: 'hint',
        category: 'tooling',
        title: 'No .editorconfig in the workspace root',
        detail:
          'Without an .editorconfig, every editor invents its own indent style and line endings, and diffs fill up with whitespace churn.',
        file: '.editorconfig',
        fix: {
          description: 'Create an .editorconfig with sensible defaults.',
          text: starter,
        },
      };
      return Promise.resolve([finding]);
    },
  },
  {
    id: 'repo.no-test-script',
    run: async (ctx, fs) => {
      if (!ctx.files.includes('package.json')) return [];
      const content = await readTextFile(fs, 'package.json', {
        maxChars: ctx.config.maxReadChars,
      });
      if (content === undefined) return [];
      const { value } = parseJsonc(content);
      if (value === undefined || value === null || typeof value !== 'object') return [];
      const scripts = (value as { scripts?: unknown }).scripts;
      const hasScripts = scripts !== null && typeof scripts === 'object';
      const hasTest = hasScripts && typeof (scripts as Record<string, unknown>).test === 'string';
      if (hasTest) return [];
      const line = content.indexOf('"scripts"');
      const finding: Finding = {
        id: 'repo.no-test-script',
        severity: 'info',
        category: 'tooling',
        title: 'package.json has no test script',
        detail: hasScripts
          ? 'A scripts block exists without a "test" entry, so `npm test` fails and CI conventions break.'
          : 'No scripts block was found, so `npm test` fails and CI conventions break.',
        file: 'package.json',
        ...(line >= 0 ? { line: content.slice(0, line).split('\n').length } : {}),
        fix: {
          description: 'Declare a test command every contributor and CI can rely on.',
          text: hasScripts ? '"test": "node --test"' : '"scripts": {\n  "test": "node --test"\n}',
        },
      };
      return [finding];
    },
  },
  {
    id: 'repo.readme-stub',
    run: async (ctx, fs) => {
      if (!isProjectShaped(ctx)) return Promise.resolve([]);
      const readme = [...rootFiles(ctx)].find((f) => README.test(f));
      if (readme === undefined) return Promise.resolve([]);
      const content = await readTextFile(fs, readme, { maxChars: ctx.config.maxReadChars });
      if (content === undefined) return Promise.resolve([]);
      const meaningful = content.replace(/\s+/g, '').length;
      if (meaningful >= 200) return Promise.resolve([]);
      const finding: Finding = {
        id: 'repo.readme-stub',
        severity: 'info',
        category: 'tooling',
        title: 'The README is nearly empty',
        detail: `"${readme}" carries ${meaningful} characters of content. A stub README makes the project look abandoned and leaves every new contributor guessing. Worth covering: what it does, install, a runnable example, and the license.`,
        file: readme,
        fix: {
          description: 'Flesh the README out: purpose, install, usage, license.',
          text: '# Project\n\nWhat it does, in two sentences.\n\n## Install\n\n## Usage\n\n## License',
        },
      };
      return Promise.resolve([finding]);
    },
  },
];
