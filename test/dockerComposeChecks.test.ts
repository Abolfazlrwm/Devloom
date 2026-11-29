import { describe, expect, it } from 'vitest';
import { dockerComposeChecks } from '../src/core/doctor/checks/dockerCompose';
import type { Check, ProjectContext } from '../src/core/types';
import { FakeFs } from './helpers/fakeFs';

function makeCtx(files: string[]): ProjectContext {
  return {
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
    },
    trusted: true,
  };
}

const byId = (checks: readonly Check[]) => new Map(checks.map((c) => [c.id, c] as const));

async function runCheck(id: string, ctx: ProjectContext, fs: FakeFs) {
  return byId(dockerComposeChecks).get(id)!.run(ctx, fs);
}

describe('compose.version-deprecated', () => {
  it('flags the obsolete top-level version key', async () => {
    const ctx = makeCtx(['docker-compose.yml']);
    const fs = new FakeFs().addFile(
      'docker-compose.yml',
      'version: "3.8"\n\nservices:\n  web:\n    image: nginx:1.25\n',
    );
    const findings = await runCheck('compose.version-deprecated', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ severity: 'warning', category: 'tooling', line: 1 });
    expect(findings[0].fix?.description).toContain('Delete');
  });

  it('accepts compose files without a version key', async () => {
    const ctx = makeCtx(['compose.yaml']);
    const fs = new FakeFs().addFile('compose.yaml', 'services:\n  web:\n    image: nginx:1.25\n');
    expect(await runCheck('compose.version-deprecated', ctx, fs)).toEqual([]);
  });
});

describe('compose.image-untagged', () => {
  it('flags an image without a tag', async () => {
    const ctx = makeCtx(['docker-compose.yml']);
    const fs = new FakeFs().addFile('docker-compose.yml', 'services:\n  web:\n    image: nginx\n');
    const findings = await runCheck('compose.image-untagged', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].title).toContain('unpinned');
  });

  it('flags the latest tag explicitly', async () => {
    const ctx = makeCtx(['docker-compose.yml']);
    const fs = new FakeFs().addFile(
      'docker-compose.yml',
      'services:\n  web:\n    image: nginx:latest\n',
    );
    const findings = await runCheck('compose.image-untagged', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].detail).toContain('latest');
  });

  it('accepts pinned tags and digests', async () => {
    const ctx = makeCtx(['docker-compose.yml']);
    const fs = new FakeFs().addFile(
      'docker-compose.yml',
      'services:\n  web:\n    image: nginx:1.25\n  db:\n    image: postgres@sha256:abcdef\n',
    );
    expect(await runCheck('compose.image-untagged', ctx, fs)).toEqual([]);
  });

  it('ignores build-only services', async () => {
    const ctx = makeCtx(['docker-compose.yml']);
    const fs = new FakeFs().addFile(
      'docker-compose.yml',
      'services:\n  app:\n    build:\n      context: .\n',
    );
    expect(await runCheck('compose.image-untagged', ctx, fs)).toEqual([]);
  });

  it('treats build+image as a tag name for the build, not a pinning problem', async () => {
    // cookiecutter-django pattern: every service builds locally and uses
    // "image" to name its own build output.
    const ctx = makeCtx(['docker-compose.yml']);
    const fs = new FakeFs().addFile(
      'docker-compose.yml',
      'services:\n  django:\n    build:\n      context: .\n      dockerfile: ./compose/local/django/Dockerfile\n    image: my_awesome_project_local_django\n',
    );
    expect(await runCheck('compose.image-untagged', ctx, fs)).toEqual([]);
  });
});

describe('compose.port-public', () => {
  it('flags a database published on all interfaces', async () => {
    const ctx = makeCtx(['docker-compose.yml']);
    const fs = new FakeFs().addFile(
      'docker-compose.yml',
      'services:\n  postgres:\n    image: postgres:16\n    ports:\n      - "5432:5432"\n',
    );
    const findings = await runCheck('compose.port-public', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ severity: 'warning', category: 'security' });
    expect(findings[0].fix?.text).toContain('127.0.0.1:5432:5432');
  });

  it('accepts loopback bindings', async () => {
    const ctx = makeCtx(['docker-compose.yml']);
    const fs = new FakeFs().addFile(
      'docker-compose.yml',
      'services:\n  postgres:\n    image: postgres:16\n    ports:\n      - "127.0.0.1:5432:5432"\n',
    );
    expect(await runCheck('compose.port-public', ctx, fs)).toEqual([]);
  });

  it('does not judge web servers', async () => {
    const ctx = makeCtx(['docker-compose.yml']);
    const fs = new FakeFs().addFile(
      'docker-compose.yml',
      'services:\n  web:\n    image: nginx:1.25\n    ports:\n      - "80:80"\n',
    );
    expect(await runCheck('compose.port-public', ctx, fs)).toEqual([]);
  });
});

describe('compose.env-secret-hardcoded', () => {
  it('flags a hardcoded password in map form', async () => {
    const ctx = makeCtx(['docker-compose.yml']);
    const fs = new FakeFs().addFile(
      'docker-compose.yml',
      'services:\n  postgres:\n    image: postgres:16\n    environment:\n      POSTGRES_PASSWORD: hunter2\n',
    );
    const findings = await runCheck('compose.env-secret-hardcoded', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ severity: 'error', category: 'security' });
    expect(findings[0].fix?.text).toBe('POSTGRES_PASSWORD=${POSTGRES_PASSWORD}');
  });

  it('flags secrets in list form', async () => {
    const ctx = makeCtx(['docker-compose.yml']);
    const fs = new FakeFs().addFile(
      'docker-compose.yml',
      'services:\n  cache:\n    image: redis:7\n    environment:\n      - REDIS_PASSWORD=letmein\n',
    );
    const findings = await runCheck('compose.env-secret-hardcoded', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].title).toContain('"cache"');
  });

  it('accepts interpolated values', async () => {
    const ctx = makeCtx(['docker-compose.yml']);
    const fs = new FakeFs().addFile(
      'docker-compose.yml',
      'services:\n  postgres:\n    image: postgres:16\n    environment:\n      POSTGRES_PASSWORD: ${DB_PASSWORD}\n',
    );
    expect(await runCheck('compose.env-secret-hardcoded', ctx, fs)).toEqual([]);
  });

  it('ignores non-secret variables', async () => {
    const ctx = makeCtx(['docker-compose.yml']);
    const fs = new FakeFs().addFile(
      'docker-compose.yml',
      'services:\n  web:\n    image: node:20\n    environment:\n      NODE_ENV: production\n',
    );
    expect(await runCheck('compose.env-secret-hardcoded', ctx, fs)).toEqual([]);
  });
});

describe('compose.env-file-missing', () => {
  it('flags a missing required env file', async () => {
    const ctx = makeCtx(['docker-compose.yml']);
    const fs = new FakeFs().addFile(
      'docker-compose.yml',
      'services:\n  app:\n    image: node:20\n    env_file:\n      - .env\n',
    );
    const findings = await runCheck('compose.env-file-missing', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ severity: 'error', category: 'dependencies' });
  });

  it('accepts optional env files', async () => {
    const ctx = makeCtx(['docker-compose.yml']);
    const fs = new FakeFs().addFile(
      'docker-compose.yml',
      'services:\n  app:\n    image: node:20\n    env_file:\n      - path: ./.envs/.local/.django\n        required: false\n',
    );
    expect(await runCheck('compose.env-file-missing', ctx, fs)).toEqual([]);
  });

  it('accepts env files that exist', async () => {
    const ctx = makeCtx(['docker-compose.yml', '.env']);
    const fs = new FakeFs()
      .addFile(
        'docker-compose.yml',
        'services:\n  app:\n    image: node:20\n    env_file:\n      - .env\n',
      )
      .addFile('.env', 'A=1\n');
    expect(await runCheck('compose.env-file-missing', ctx, fs)).toEqual([]);
  });
});

describe('compose.parse-failed', () => {
  it('notices templated compose files without crashing other checks', async () => {
    // Mirrors cookiecutter-django's Jinja-templated compose files, which
    // cannot appear in real projects but do in their templates.
    const templated =
      "volumes:\n  {{ cookiecutter.project_slug }}_local_postgres_data: {}\n\nservices:\n  django:{% if cookiecutter.use_celery == 'y' %} &django{% endif %}\n    image: {{ cookiecutter.project_slug }}_local_django\n";
    const ctx = makeCtx(['docker-compose.yml']);
    const fs = new FakeFs().addFile('docker-compose.yml', templated);
    const findings = await runCheck('compose.parse-failed', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('info');
    expect(findings[0].title).toContain('could not parse');
    // The other checks degrade gracefully to no findings, not crashes.
    expect(await runCheck('compose.version-deprecated', ctx, fs)).toEqual([]);
    expect(await runCheck('compose.image-untagged', ctx, fs)).toEqual([]);
  });
});
