import { describe, expect, it } from 'vitest';
import { analyzeWorkspace } from '../src/core/analyzer/analyze';
import { DEFAULT_ANALYSIS_CONFIG } from '../src/core/types';
import { FakeFs } from './helpers/fakeFs';
import { loadFixture } from './helpers/fixtures';

describe('analyzeWorkspace', () => {
  it('analyzes the django-basic fixture end to end', async () => {
    const fs = loadFixture('django-basic');
    const result = await analyzeWorkspace({
      root: '/workspace/django-basic',
      workspaceName: 'django-basic',
      trusted: true,
      fs,
    });
    expect(result.context.files).toContain('manage.py');
    expect(result.context.files).toContain('mysite/settings.py');
    expect(result.context.detections.languages.map((l) => l.id)).toContain('python');
    expect(result.context.detections.packageManagers.map((p) => p.id)).toContain('pip');
    expect(result.context.detections.frameworks.map((f) => f.id)).toContain('django');
    expect(result.findings.map((f) => f.id)).toEqual([
      'env.gitignore-env',
      'django.debug-true',
      'django.secret-key-unsafe',
      'env.example-out-of-sync',
      'django.allowed-hosts-empty',
      'repo.readme-missing',
      'ci.config-missing',
      'env.venv-missing',
      'repo.editorconfig-missing',
      'django.migrations-missing',
      'repo.license-missing',
    ]);
    expect(result.checkResults.map((r) => r.checkId)).toEqual([
      'deps.package-json-invalid',
      'deps.node-modules-missing',
      'deps.no-lockfile',
      'deps.multiple-lockfiles',
      'deps.pm-mismatch',
      'deps.python-multiple-sources',
      'deps.requirements-unpinned',
      'deps.non-registry-deps',
      'node.entry-missing',
      'env.gitignore-env',
      'env.example-missing',
      'env.example-out-of-sync',
      'env.venv-missing',
      'django.debug-true',
      'django.secret-key-unsafe',
      'django.allowed-hosts-empty',
      'django.migrations-missing',
      'compose.version-deprecated',
      'compose.image-untagged',
      'compose.port-public',
      'compose.env-secret-hardcoded',
      'compose.env-file-missing',
      'compose.parse-failed',
      'container.dockerignore-missing',
      'container.latest-tag',
      'container.env-secret',
      'container.add-url',
      'tsconfig.missing',
      'tsconfig.strict-off',
      'tsconfig.extends-missing',
      'tsconfig.include-missing',
      'tsconfig.target-legacy',
      'monorepo.workspace-dead',
      'monorepo.package-metadata',
      'monorepo.mixed-package-managers',
      'monorepo.root-not-private',
      'vcs.gitignore-missing',
      'vcs.env-not-ignored',
      'vcs.dependencies-dir-not-ignored',
      'vcs.os-junk-tracked',
      'vcs.lockfile-ignored',
      'security.credential-file-tracked',
      'security.npmrc-auth-token',
      'ci.config-missing',
      'ci.secrets-in-workflow',
      'ci.cache-hint',
      'repo.readme-missing',
      'repo.license-missing',
      'repo.editorconfig-missing',
      'repo.no-test-script',
      'repo.readme-stub',
    ]);
    expect(result.context.trusted).toBe(true);
  });

  it('analyzes the node-basic fixture end to end', async () => {
    const fs = loadFixture('node-basic');
    const result = await analyzeWorkspace({
      root: '/workspace/node-basic',
      workspaceName: 'node-basic',
      trusted: true,
      fs,
    });
    expect(result.context.detections.languages.map((l) => l.id)).toContain('javascript');
    expect(result.context.detections.packageManagers.map((p) => p.id)).toContain('pnpm');
    expect(result.context.detections.frameworks.map((f) => f.id)).toContain('express');
    expect(result.context.detections.scripts).toMatchObject({ dev: 'node src/index.js' });
  });

  it('reports progress messages', async () => {
    const calls: string[] = [];
    const result = await analyzeWorkspace({
      root: '/w',
      workspaceName: 'w',
      trusted: true,
      fs: loadFixture('node-basic'),
      onProgress: (message) => calls.push(message),
    });
    expect(result.context.files.length).toBeGreaterThan(0);
    expect(calls.slice(0, 4)).toEqual([
      'Collecting workspace files',
      'Detecting languages and package managers',
      'Detecting frameworks and scripts',
      'Running doctor checks',
    ]);
    expect(calls.filter((m) => m.startsWith('Running check '))).toHaveLength(51);
    expect(calls[calls.length - 1]).toBe('Analysis complete');
  });

  it('honors config overrides and flags truncation', async () => {
    const fs = loadFixture('django-basic');
    const result = await analyzeWorkspace({
      root: '/w',
      workspaceName: 'w',
      trusted: true,
      fs,
      config: { maxFiles: 3 },
    });
    expect(result.context.truncated).toBe(true);
    expect(result.context.files.length).toBe(3);
    expect(result.context.config.maxFiles).toBe(3);
    expect(result.context.config.excluded).toEqual(DEFAULT_ANALYSIS_CONFIG.excluded);
  });

  it('aborts through the signal', async () => {
    const controller = new AbortController();
    const promise = analyzeWorkspace({
      root: '/w',
      workspaceName: 'w',
      trusted: true,
      fs: loadFixture('node-basic'),
      signal: controller.signal,
    });
    controller.abort();
    await expect(promise).rejects.toThrow();
  });

  it('handles empty workspaces gracefully', async () => {
    const fs = new FakeFs().addFile('notes.txt', 'nothing here');
    const result = await analyzeWorkspace({
      root: '/w',
      workspaceName: 'w',
      trusted: true,
      fs,
    });
    expect(result.context.files).toEqual(['notes.txt']);
    expect(result.context.detections.languages).toEqual([]);
    expect(result.context.detections.additionalEcosystems).toEqual([]);
  });

  it('applies .devloomrc.json rules and reports the usage summary', async () => {
    const fs = loadFixture('django-basic').addFile(
      '.devloomrc.json',
      '{"rules": {"repo.*": "off", "env.gitignore-env": "info"}, "ignore": ["mysite/"]}',
    );
    const result = await analyzeWorkspace({
      root: '/workspace/django-basic',
      workspaceName: 'django-basic',
      trusted: true,
      fs,
    });

    // repo.* silenced, env.gitignore-env re-severitied.
    expect(result.findings.map((f) => f.id)).not.toContain('repo.readme-missing');
    const env = result.findings.find((f) => f.id === 'env.gitignore-env');
    expect(env?.severity).toBe('info');
    // Findings under mysite/ are ignored.
    expect(result.findings.some((f) => f.file?.startsWith('mysite/'))).toBe(false);
    // The health score is computed after suppression, so it improves.
    expect(result.rc).toMatchObject({ rules: 2, ignore: 1, overridden: 1 });
    expect(result.rc?.suppressed).toBeGreaterThan(0);
  });

  it('reports a broken .devloomrc.json as an rc finding without applying it', async () => {
    const fs = loadFixture('django-basic').addFile('.devloomrc.json', '{ "rules": ');
    const result = await analyzeWorkspace({
      root: '/workspace/django-basic',
      workspaceName: 'django-basic',
      trusted: true,
      fs,
    });

    expect(result.findings.map((f) => f.id)).toContain('rc.parse-failed');
    expect(result.checkResults.map((r) => r.checkId)).toContain('rc');
    expect(result.rc).toBeUndefined();
    // The untouched findings still flow.
    expect(result.findings.map((f) => f.id)).toContain('django.debug-true');
  });

  it('leaves results untouched when .devloomrc.json is empty', async () => {
    const fs = loadFixture('django-basic').addFile('.devloomrc.json', '{}');
    const result = await analyzeWorkspace({
      root: '/workspace/django-basic',
      workspaceName: 'django-basic',
      trusted: true,
      fs,
    });
    expect(result.rc).toBeUndefined();
    expect(result.checkResults.map((r) => r.checkId)).not.toContain('rc');
  });
});
