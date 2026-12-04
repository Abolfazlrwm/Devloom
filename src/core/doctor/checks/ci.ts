import type { Check, Finding, ProjectContext } from '../../types';

/**
 * Continuous-integration checks.
 *
 * The doctor looks for the config files of the CI systems it knows and
 * prescribes a ready-to-paste GitHub Actions starter when none of them is
 * present. Everything here is read-only: the starter is a suggestion to
 * copy, never a file DEVLOOM writes.
 */

/** Signals that some CI system already watches this repository. */
const CI_SIGNALS: Array<{ label: string; test: (file: string) => boolean }> = [
  { label: 'GitHub Actions', test: (f) => /(^|\/)\.github\/workflows\/[^/]+\.ya?ml$/i.test(f) },
  { label: 'GitLab CI', test: (f) => /(^|\/)\.gitlab-ci\.yml$/i.test(f) },
  { label: 'CircleCI', test: (f) => /(^|\/)\.circleci\/config\.ya?ml$/i.test(f) },
  { label: 'Azure Pipelines', test: (f) => /(^|\/)azure-pipelines\.ya?ml$/i.test(f) },
  { label: 'Bitbucket Pipelines', test: (f) => /(^|\/)bitbucket-pipelines\.ya?ml$/i.test(f) },
  { label: 'Travis CI', test: (f) => /(^|\/)\.travis\.ya?ml$/i.test(f) },
  { label: 'Drone', test: (f) => /(^|\/)\.drone\.ya?ml$/i.test(f) },
  { label: 'Woodpecker', test: (f) => /(^|\/)\.(woodpecker|github\.workflows)\.ya?ml$/i.test(f) },
  { label: 'Jenkins', test: (f) => /(^|\/)jenkinsfile(\.[^/]*)?$/i.test(f) },
];

function isProjectShaped(ctx: ProjectContext): boolean {
  return (
    ctx.files.includes('package.json') ||
    ctx.files.includes('requirements.txt') ||
    ctx.files.includes('pyproject.toml') ||
    ctx.files.includes('Pipfile') ||
    ctx.files.includes('setup.py')
  );
}

/** Lockfile-aware install command for a Node workflow. */
function nodeInstallCommand(ctx: ProjectContext): string {
  const managers = ctx.detections.packageManagers.filter((m) => m.ecosystem === 'node');
  const primary = managers[0]?.id;
  if (primary === 'pnpm') return 'pnpm install --frozen-lockfile';
  if (primary === 'yarn') return 'yarn --frozen-lockfile';
  if (primary === 'bun') return 'bun install --frozen-lockfile';
  return 'npm ci';
}

/** Test command for a Node workflow, or null when nothing is testable yet. */
function nodeTestCommand(ctx: ProjectContext): string | null {
  const managers = ctx.detections.packageManagers.filter((m) => m.ecosystem === 'node');
  const primary = managers[0]?.id;
  const run =
    primary === 'pnpm'
      ? 'pnpm test'
      : primary === 'yarn'
        ? 'yarn test'
        : primary === 'bun'
          ? 'bun test'
          : 'npm test';
  return typeof ctx.detections.scripts.test === 'string' ? run : null;
}

/** GitHub Actions starter for a Node project. */
function nodeStarter(ctx: ProjectContext): string {
  const test = nodeTestCommand(ctx);
  return [
    'name: CI',
    '',
    'on:',
    '  push:',
    '    branches: [main]',
    '  pull_request:',
    '',
    'jobs:',
    '  build:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - uses: actions/checkout@v4',
    '      - uses: actions/setup-node@v4',
    '        with:',
    '          node-version: 20',
    `      - run: ${nodeInstallCommand(ctx)}`,
    ...(test === null ? [] : [`      - run: ${test}`]),
  ].join('\n');
}

/** GitHub Actions starter for a Python project. */
function pythonStarter(ctx: ProjectContext): string {
  const install = ctx.files.includes('requirements.txt')
    ? 'pip install -r requirements.txt'
    : 'pip install .';
  const djangoApp = ctx.detections.frameworks.some((f) => f.id === 'django');
  const test = djangoApp ? 'python manage.py test' : 'python -m pytest';
  return [
    'name: CI',
    '',
    'on:',
    '  push:',
    '    branches: [main]',
    '  pull_request:',
    '',
    'jobs:',
    '  build:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - uses: actions/checkout@v4',
    '      - uses: actions/setup-python@v5',
    '        with:',
    '          python-version: "3.12"',
    `      - run: ${install}`,
    `      - run: ${test} # adjust to your real test command`,
  ].join('\n');
}

/** Generic starter when no stack-specific recipe fits. */
function genericStarter(): string {
  return [
    'name: CI',
    '',
    'on:',
    '  push:',
    '    branches: [main]',
    '  pull_request:',
    '',
    'jobs:',
    '  build:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - uses: actions/checkout@v4',
    '      - run: echo "Replace with your build and test commands"',
  ].join('\n');
}

/**
 * Fires once when a code project carries no recognized CI configuration,
 * with a stack-aware GitHub Actions starter as the copyable fix.
 */
export const ciChecks: readonly Check[] = [
  {
    id: 'ci.config-missing',
    run: (ctx) => {
      if (!isProjectShaped(ctx)) return Promise.resolve([]);
      for (const file of ctx.files) {
        const watcher = CI_SIGNALS.find((signal) => signal.test(file));
        if (watcher !== undefined) return Promise.resolve([]);
      }
      const isNode =
        ctx.detections.languages.some((l) => l.id === 'javascript' || l.id === 'typescript') ||
        ctx.files.includes('package.json');
      const isPython =
        ctx.detections.languages.some((l) => l.id === 'python') ||
        ctx.files.includes('requirements.txt');
      const starter = isNode ? nodeStarter(ctx) : isPython ? pythonStarter(ctx) : genericStarter();
      const finding: Finding = {
        id: 'ci.config-missing',
        severity: 'info',
        category: 'tooling',
        title: 'No CI configuration detected',
        detail:
          'None of the known CI systems (GitHub Actions, GitLab CI, CircleCI, Azure Pipelines, Bitbucket, Travis, Drone, Woodpecker, Jenkins) has a config file here. Every push runs unreviewed, and regressions reach main unnoticed.',
        fix: {
          description: 'Start with this GitHub Actions workflow in .github/workflows/ci.yml.',
          text: starter,
        },
      };
      return Promise.resolve([finding]);
    },
  },
];
