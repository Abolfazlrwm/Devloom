/**
 * Launches a real (headless-friendly) VS Code with the packaged VSIX bits and
 * runs test/integration/vsixWorkspace.integ.ts against a real workspace.
 *
 * Usage:
 *   DEVLOOM_VSIX_DIR=<extracted vsix> node test/integration/run.mjs <dir> [dir2 ...] [--out <outputDir>]
 *
 * - One directory opens a single-root workspace; two or more directories
 *   open a multi-root workspace (v0.7.0 support).
 * - Downloads VS Code Stable through @vscode/test-electron (cached).
 * - Proves the VSIX installs through the VS Code CLI (`--install-extension`).
 * - Runs the deep assertions with `extensionDevelopmentPath` pointing at the
 *   extracted VSIX — the exact bits users get from a release.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { build } from 'esbuild';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  downloadAndUnzipVSCode,
  resolveCliPathFromVSCodeExecutablePath,
  runTests,
} from '@vscode/test-electron';

async function main() {
  const vsixDir = process.env.DEVLOOM_VSIX_DIR;
  const vsixFile = process.env.DEVLOOM_VSIX_FILE;
  const rawArgs = process.argv.slice(2);
  const outIndex = rawArgs.indexOf('--out');
  const outputDir = outIndex >= 0 ? rawArgs[outIndex + 1] : undefined;
  const workspaceDirs = rawArgs.filter((arg, index) => arg !== '--out' && index !== outIndex + 1);

  if (vsixDir === undefined || !existsSync(vsixDir)) {
    throw new Error('DEVLOOM_VSIX_DIR must point at the extracted VSIX extension folder');
  }
  if (workspaceDirs.length === 0) {
    throw new Error('pass at least one workspace directory');
  }
  for (const dir of workspaceDirs) {
    if (!existsSync(dir)) throw new Error(`workspace dir does not exist: ${dir}`);
  }

  // VS Code cannot run TypeScript directly: compile the runner first.
  const testsOut = path.resolve(import.meta.dirname, 'out', 'vsixWorkspace.js');
  await build({
    entryPoints: [path.resolve(import.meta.dirname, 'vsixWorkspace.integ.ts')],
    outfile: testsOut,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    external: ['vscode'],
    logLevel: 'silent',
    sourcemap: true,
  });

  // Pre-installed editor (env DEVLOOM_VSCODE_PATH) wins over the download —
  // useful in sandboxes where update.code.visualstudio.com is unreachable.
  const preinstalled = process.env.DEVLOOM_VSCODE_PATH;
  const vscodeExecutablePath =
    preinstalled !== undefined && existsSync(preinstalled)
      ? preinstalled
      : await downloadAndUnzipVSCode('stable');
  let cliPath = resolveCliPathFromVSCodeExecutablePath(vscodeExecutablePath);
  if (!existsSync(cliPath)) {
    // VSCodium and other community builds ship a differently named CLI.
    const dir = path.dirname(cliPath);
    const candidate = readdirSync(dir).find((name) => !name.includes('tunnel'));
    if (candidate !== undefined) cliPath = path.join(dir, candidate);
  }

  // Install the actual .vsix through the VS Code CLI: proves the artifact is
  // installable, exactly like a user double-clicking it.
  if (vsixFile !== undefined && existsSync(vsixFile)) {
    const install = spawnSync(cliPath, ['--install-extension', vsixFile], {
      encoding: 'utf8',
    });
    if (install.status !== 0) {
      throw new Error(`VSIX install failed:\n${install.stdout}\n${install.stderr}`);
    }
    console.log(`[run-integration] installed ${path.basename(vsixFile)} via VS Code CLI`);
  }

  const resolved = workspaceDirs.map((dir) => path.resolve(dir));
  const workspaceName =
    resolved.length === 1
      ? path.basename(resolved[0])
      : resolved.map((dir) => path.basename(dir)).join('+');
  const output =
    outputDir !== undefined ? path.join(outputDir, `${workspaceName}.json`) : undefined;

  await runTests({
    vscodeExecutablePath,
    extensionDevelopmentPath: vsixDir,
    extensionTestsPath: testsOut,
    launchArgs: [
      ...resolved,
      // Fresh user state per run: without this, VS Code restores the previous
      // run's workspace and merges folders across invocations.
      `--user-data-dir=${mkdtempSync(path.join(os.tmpdir(), 'devloom-vscode-run-'))}`,
      '--disable-extensions',
      '--disable-gpu',
      '--disable-workspace-trust',
    ],
    extensionTestsEnv: {
      DEVLOOM_TEST_WORKSPACE: resolved[0],
      DEVLOOM_TEST_WORKSPACE_DIRS: JSON.stringify(resolved),
      ...(output !== undefined ? { DEVLOOM_TEST_OUTPUT: output } : {}),
    },
  });
  console.log(`[run-integration] ${workspaceName}: OK`);
}

main().catch((error) => {
  console.error('[run-integration] FAILED:', error);
  process.exit(1);
});
