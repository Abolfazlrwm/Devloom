import { describe, expect, it } from 'vitest';
import { securityChecks } from '../src/core/doctor/checks/security';
import type { Check, Detections, ProjectContext } from '../src/core/types';
import { FakeFs } from './helpers/fakeFs';

function setup(
  files: string[],
  fileContents: Record<string, string> = {},
  opts: { trusted?: boolean } = {},
): { ctx: ProjectContext; fs: FakeFs } {
  const fs = new FakeFs();
  for (const file of files) fs.addFile(file, fileContents[file] ?? '');
  const ctx: ProjectContext = {
    root: '/w/demo',
    workspaceName: 'demo',
    files,
    truncated: false,
    config: { maxFiles: 1000, excluded: [], maxReadChars: 100_000 },
    detections: {
      languages: [],
      packageManagers: [],
      frameworks: [],
      scripts: {},
      additionalEcosystems: [],
      ...({} as Partial<Detections>),
    },
    trusted: opts.trusted ?? true,
  };
  return { ctx, fs };
}

const byId = (checks: readonly Check[]) => new Map(checks.map((c) => [c.id, c] as const));
const runCredential = (ctx: ProjectContext, fs: FakeFs) =>
  byId(securityChecks).get('security.credential-file-tracked')!.run(ctx, fs);
const runNpmrc = (ctx: ProjectContext, fs: FakeFs) =>
  byId(securityChecks).get('security.npmrc-auth-token')!.run(ctx, fs);

describe('security.credential-file-tracked', () => {
  it('errors on unambiguous private key files by name alone', async () => {
    const { ctx, fs } = setup(['id_rsa', 'src/index.js']);
    const findings = await runCredential(ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ severity: 'error', category: 'security', file: 'id_rsa' });
    expect(findings[0].fix?.text).toContain('git rm --cached');
  });

  it('ignores public keys and certificate files', async () => {
    const { ctx, fs } = setup(['id_rsa.pub', 'server.pem', 'src/index.js'], {
      'server.pem': '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n',
    });
    expect(await runCredential(ctx, fs)).toHaveLength(0);
  });

  it('errors on .pem content that is a real private key', async () => {
    const { ctx, fs } = setup(['server.pem'], {
      'server.pem': '-----BEGIN RSA PRIVATE KEY-----\nMIIB\n-----END RSA PRIVATE KEY-----\n',
    });
    const findings = await runCredential(ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('error');
    expect(findings[0].detail).toContain('PRIVATE KEY');
  });

  it('warns without reading content in untrusted workspaces', async () => {
    const { ctx, fs } = setup(['server.key'], {}, { trusted: false });
    const findings = await runCredential(ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('warning');
    expect(findings[0].detail).toContain('untrusted');
  });

  it('flags .git-credentials and .p12 archives wherever they sit', async () => {
    const { ctx, fs } = setup(['.git-credentials', 'certs/app.p12']);
    const findings = await runCredential(ctx, fs);
    expect(findings.map((f) => f.file).sort()).toEqual(['.git-credentials', 'certs/app.p12']);
  });
});

describe('security.npmrc-auth-token', () => {
  it('errors on a literal _authToken without leaking its value', async () => {
    const { ctx, fs } = setup(['.npmrc'], {
      '.npmrc': '//registry.npmjs.org/:_authToken=npm_SUPERSECRET123\n',
    });
    const findings = await runNpmrc(ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ severity: 'error', category: 'security', file: '.npmrc' });
    expect(JSON.stringify(findings[0])).not.toContain('npm_SUPERSECRET123');
    expect(findings[0].fix?.text).toContain('${NPM_TOKEN}');
  });

  it('passes a token-free .npmrc', async () => {
    const { ctx, fs } = setup(['.npmrc'], {
      '.npmrc': 'save-exact=true\n//registry.npmjs.org/:always-auth=false\n',
    });
    expect(await runNpmrc(ctx, fs)).toHaveLength(0);
  });

  it('does not read files in untrusted workspaces', async () => {
    const { ctx, fs } = setup(
      ['.npmrc'],
      { '.npmrc': '_authToken=npm_SECRET\n' },
      { trusted: false },
    );
    expect(await runNpmrc(ctx, fs)).toHaveLength(0);
  });
});
