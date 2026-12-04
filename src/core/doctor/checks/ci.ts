import { readTextFile } from '../../fs/read';
import { parse as parseYaml } from 'yaml';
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
const WORKFLOW_FILE = /(^|\/)\.github\/workflows\/[^/]+\.ya?ml$/i;

/** Environment variable names that look like credentials. Bare `key` is excluded: cache keys are everywhere. */
const WORKFLOW_SECRET_KEYS =
  /(password|passwd|secret|token|credential|passphrase|api[-_]?key|access[-_]?key|auth[-_]?token)/i;

function lineOf(content: string, needle: string): number | undefined {
  const idx = content.indexOf(needle);
  if (idx < 0) return undefined;
  let line = 1;
  for (let i = 0; i < idx; i += 1) {
    if (content.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

interface WorkflowStep {
  uses?: unknown;
  run?: unknown;
  env?: unknown;
  with?: unknown;
}

function workflowFiles(ctx: ProjectContext): string[] {
  return ctx.files.filter((f) => WORKFLOW_FILE.test(f));
}

function parseWorkflow(content: string): Record<string, unknown> | undefined {
  try {
    const doc = parseYaml(content) as unknown;
    if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) return undefined;
    return doc as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

/** Collects every env entry whose value looks like a literal secret. */
function envOffenders(
  doc: Record<string, unknown>,
  content: string,
): Array<{ line: number; key: string; where: string }> {
  const offenders: Array<{ line: number; key: string; where: string }> = [];
  const scan = (env: unknown, where: string): void => {
    if (env === null || typeof env !== 'object' || Array.isArray(env)) return;
    for (const [key, value] of Object.entries(env as Record<string, unknown>)) {
      if (typeof value !== 'string') continue;
      if (value === '' || value.includes('${{') || value.startsWith('$')) continue;
      if (!WORKFLOW_SECRET_KEYS.test(key)) continue;
      offenders.push({ line: lineOf(content, key) ?? 1, key, where });
    }
  };
  scan(doc.env, 'workflow env');
  const jobs = doc.jobs;
  if (jobs === null || typeof jobs !== 'object' || Array.isArray(jobs)) return offenders;
  for (const [job, spec] of Object.entries(jobs as Record<string, unknown>)) {
    if (spec === null || typeof spec !== 'object' || Array.isArray(spec)) continue;
    const jobSpec = spec as { env?: unknown; steps?: unknown };
    scan(jobSpec.env, `job "${job}" env`);
    if (!Array.isArray(jobSpec.steps)) continue;
    for (const step of jobSpec.steps) {
      if (step === null || typeof step !== 'object' || Array.isArray(step)) continue;
      scan((step as WorkflowStep).env, `job "${job}" step env`);
    }
  }
  return offenders;
}

function collectSteps(doc: Record<string, unknown>): WorkflowStep[] {
  const steps: WorkflowStep[] = [];
  const jobs = doc.jobs;
  if (jobs === null || typeof jobs !== 'object' || Array.isArray(jobs)) return steps;
  for (const spec of Object.values(jobs as Record<string, unknown>)) {
    if (spec === null || typeof spec !== 'object' || Array.isArray(spec)) continue;
    const jobSteps = (spec as { steps?: unknown }).steps;
    if (!Array.isArray(jobSteps)) continue;
    for (const step of jobSteps) {
      if (step !== null && typeof step === 'object' && !Array.isArray(step)) {
        steps.push(step as WorkflowStep);
      }
    }
  }
  return steps;
}

const NODE_INSTALL = /(npm ci|npm install|pnpm (install|i)\b|yarn install|bun install)/;
const ANY_INSTALL =
  /(npm ci|npm install|pnpm (install|i)\b|yarn install|bun install|pip install|uv sync|poetry install)/;
const SETUP_ACTIONS = /(^|\/)actions\/setup-(node|python|go)@/;

function hasCaching(steps: WorkflowStep[]): boolean {
  for (const step of steps) {
    const uses = typeof step.uses === 'string' ? step.uses : '';
    if (uses.startsWith('actions/cache')) return true;
    if (SETUP_ACTIONS.test(uses)) {
      const withBlock = step.with;
      if (withBlock !== null && typeof withBlock === 'object' && !Array.isArray(withBlock)) {
        const cache = (withBlock as Record<string, unknown>).cache;
        if (cache !== undefined && cache !== null && cache !== false && cache !== '') return true;
      }
    }
  }
  return false;
}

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
  {
    id: 'ci.secrets-in-workflow',
    run: async (ctx, fs) => {
      const findings: Finding[] = [];
      for (const file of workflowFiles(ctx)) {
        const content = await readTextFile(fs, file, { maxChars: ctx.config.maxReadChars });
        if (content === undefined) continue;
        const doc = parseWorkflow(content);
        if (doc === undefined) continue;
        const offenders = envOffenders(doc, content);
        if (offenders.length === 0) continue;
        findings.push({
          id: 'ci.secrets-in-workflow',
          severity: 'warning',
          category: 'security',
          title: `${file} hard-codes what looks like a secret`,
          detail: `${offenders.map((o) => `line ${o.line}: ${o.key} (${o.where})`).join(', ')}. Workflow files are readable by everyone with repository access and by every app installed on it. Reference GitHub's encrypted secret store instead — \${{ secrets.NAME }}.`,
          file,
          line: offenders[0].line,
          fix: {
            description: 'Move the value into a repository secret and reference it.',
            text: '# Settings → Secrets and variables → Actions, then:\nenv:\n  API_TOKEN: ${{ secrets.API_TOKEN }}',
          },
        });
      }
      return findings;
    },
  },
  {
    id: 'ci.cache-hint',
    run: async (ctx, fs) => {
      const findings: Finding[] = [];
      for (const file of workflowFiles(ctx)) {
        const content = await readTextFile(fs, file, { maxChars: ctx.config.maxReadChars });
        if (content === undefined) continue;
        const doc = parseWorkflow(content);
        if (doc === undefined) continue;
        const steps = collectSteps(doc);
        const installs = steps.some((s) => typeof s.run === 'string' && ANY_INSTALL.test(s.run));
        if (!installs || hasCaching(steps)) continue;
        const pythonOnly = steps.every((s) => {
          const run = typeof s.run === 'string' ? s.run : '';
          return !NODE_INSTALL.test(run);
        });
        const nodePm = ctx.detections.packageManagers.find((m) => m.ecosystem === 'node')?.id;
        const cacheParam = pythonOnly
          ? 'pip'
          : nodePm === 'pnpm' || nodePm === 'yarn'
            ? nodePm
            : 'npm';
        findings.push({
          id: 'ci.cache-hint',
          severity: 'hint',
          category: 'tooling',
          title: `${file} reinstalls dependencies on every run`,
          detail:
            'Every CI run downloads the whole dependency tree: slower builds, flaky installs whenever the registry hiccups, more egress. The setup actions persist the package-manager cache between runs with one extra line.',
          file,
          line: lineOf(content, 'steps:') ?? 1,
          fix: {
            description: 'Enable the built-in cache of the setup action.',
            text: pythonOnly
              ? '- uses: actions/setup-python@v5\n  with:\n    python-version: "3.12"\n    cache: pip'
              : `- uses: actions/setup-node@v4\n  with:\n    node-version: 20\n    cache: ${cacheParam}   # derives the key from the lockfile`,
          },
        });
      }
      return findings;
    },
  },
];
