import { describe, expect, it } from 'vitest';
import { djangoChecks } from '../src/core/doctor/checks/django';
import type { Check, ProjectContext } from '../src/core/types';
import { FakeFs } from './helpers/fakeFs';
import { analyzeWorkspace } from '../src/core/analyzer/analyze';
import { loadFixture } from './helpers/fixtures';

function makeCtx(files: string[], django: boolean): ProjectContext {
  return {
    root: '/w/demo',
    workspaceName: 'demo',
    files,
    truncated: false,
    config: { maxFiles: 1000, excluded: [], maxReadChars: 100_000 },
    detections: {
      languages: [],
      packageManagers: [],
      frameworks: django ? [{ id: 'django', name: 'Django', evidence: ['manage.py'] }] : [],
      scripts: {},
      additionalEcosystems: [],
    },
    trusted: true,
  };
}

const byId = (checks: readonly Check[]) => new Map(checks.map((c) => [c.id, c] as const));

async function runCheck(id: string, ctx: ProjectContext, fs: FakeFs) {
  return byId(djangoChecks).get(id)!.run(ctx, fs);
}

describe('django.debug-true', () => {
  it('flags DEBUG = True with its line number', async () => {
    const ctx = makeCtx(['mysite/settings.py'], true);
    const fs = new FakeFs().addFile('mysite/settings.py', 'A = 1\n\nDEBUG = True\n\nB = 2\n');
    const findings = await runCheck('django.debug-true', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      severity: 'error',
      category: 'security',
      file: 'mysite/settings.py',
      line: 3,
      fix: { text: 'DEBUG = False' },
    });
  });

  it('accepts DEBUG=False and commented lines', async () => {
    const ctx = makeCtx(['mysite/settings.py'], true);
    const fs = new FakeFs().addFile(
      'mysite/settings.py',
      'DEBUG = False\n# DEBUG = True\nX = "DEBUG = True"\n',
    );
    expect(await runCheck('django.debug-true', ctx, fs)).toEqual([]);
  });

  it('stays silent for non-django projects', async () => {
    const ctx = makeCtx(['mysite/settings.py'], false);
    const fs = new FakeFs().addFile('mysite/settings.py', 'DEBUG = True\n');
    expect(await runCheck('django.debug-true', ctx, fs)).toEqual([]);
  });
});

describe('django.secret-key-unsafe', () => {
  it('flags a hardcoded secret key', async () => {
    const ctx = makeCtx(['mysite/settings.py'], true);
    const fs = new FakeFs().addFile('mysite/settings.py', "SECRET_KEY = 'django-insecure-abc'\n");
    const findings = await runCheck('django.secret-key-unsafe', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('error');
    expect(findings[0].fix?.text).toBe('SECRET_KEY = os.environ["SECRET_KEY"]');
  });

  it('flags an empty secret key', async () => {
    const ctx = makeCtx(['mysite/settings.py'], true);
    const fs = new FakeFs().addFile('mysite/settings.py', "SECRET_KEY = ''\n");
    const findings = await runCheck('django.secret-key-unsafe', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].title).toContain('hardcoded');
  });

  it('warns when SECRET_KEY is missing entirely', async () => {
    const ctx = makeCtx(['mysite/settings.py'], true);
    const fs = new FakeFs().addFile('mysite/settings.py', 'DEBUG = False\n');
    const findings = await runCheck('django.secret-key-unsafe', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('warning');
    expect(findings[0].title).toContain('not defined');
  });

  it('accepts environment-based secret keys', async () => {
    const ctx = makeCtx(['mysite/settings.py', 'config/settings/prod.py'], true);
    const fs = new FakeFs()
      .addFile('mysite/settings.py', 'SECRET_KEY = os.environ["SECRET_KEY"]\n')
      .addFile('config/settings/prod.py', 'SECRET_KEY = os.getenv("SECRET_KEY")\n');
    expect(await runCheck('django.secret-key-unsafe', ctx, fs)).toEqual([]);
  });

  it('accepts django-environ helper keys (cookiecutter-django style)', async () => {
    const ctx = makeCtx(['config/settings/production.py', 'config/settings/local.py'], true);
    const fs = new FakeFs()
      .addFile('config/settings/production.py', 'SECRET_KEY = env("DJANGO_SECRET_KEY")\n')
      .addFile(
        'config/settings/local.py',
        'SECRET_KEY = env(\n    "DJANGO_SECRET_KEY",\n    default="local-key",\n)\n',
      );
    expect(await runCheck('django.secret-key-unsafe', ctx, fs)).toEqual([]);
  });

  it('accepts os.environ imported directly and from os import environ', async () => {
    const ctx = makeCtx(['config/settings/base.py'], true);
    const fs = new FakeFs().addFile(
      'config/settings/base.py',
      'from os import environ\nSECRET_KEY = environ["SECRET_KEY"]\n',
    );
    expect(await runCheck('django.secret-key-unsafe', ctx, fs)).toEqual([]);
  });

  it('accepts cookiecutter-django split settings (key lives in one sibling)', async () => {
    const ctx = makeCtx(
      ['config/settings/__init__.py', 'config/settings/base.py', 'config/settings/production.py'],
      true,
    );
    const fs = new FakeFs()
      .addFile('config/settings/__init__.py', '')
      .addFile('config/settings/base.py', 'DEBUG = False\n')
      .addFile('config/settings/production.py', 'SECRET_KEY = env("DJANGO_SECRET_KEY")\n');
    expect(await runCheck('django.secret-key-unsafe', ctx, fs)).toEqual([]);
  });
});

describe('django.allowed-hosts-empty', () => {
  it('flags an empty ALLOWED_HOSTS list', async () => {
    const ctx = makeCtx(['mysite/settings.py'], true);
    const fs = new FakeFs().addFile('mysite/settings.py', 'ALLOWED_HOSTS = []\n');
    const findings = await runCheck('django.allowed-hosts-empty', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ severity: 'warning', category: 'framework' });
  });

  it('accepts populated lists and multi-line variants', async () => {
    const ctx = makeCtx(['mysite/settings.py'], true);
    const fs = new FakeFs().addFile(
      'mysite/settings.py',
      'ALLOWED_HOSTS = ["example.com"]\nALLOWED_HOSTS = [\n    "a.com",\n    "b.com",\n]\n',
    );
    expect(await runCheck('django.allowed-hosts-empty', ctx, fs)).toEqual([]);
  });
});

describe('django.migrations-missing', () => {
  it('hints at apps with models but no migrations folder', async () => {
    const ctx = makeCtx(['app/models.py', 'app/apps.py'], true);
    const fs = new FakeFs().addFile('app/models.py', 'class Task(models.Model):\n    pass\n');
    const findings = await runCheck('django.migrations-missing', ctx, fs);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      severity: 'hint',
      file: 'app/models.py',
      fix: { text: 'python manage.py makemigrations app' },
    });
  });

  it('stays silent when migrations exist', async () => {
    const ctx = makeCtx(['app/models.py', 'app/migrations/0001_initial.py'], true);
    const fs = new FakeFs()
      .addFile('app/models.py', '')
      .addFile('app/migrations/0001_initial.py', '');
    expect(await runCheck('django.migrations-missing', ctx, fs)).toEqual([]);
  });
});

describe('django checks through analyzeWorkspace', () => {
  it('produces the full expected finding set for django-basic', async () => {
    const result = await analyzeWorkspace({
      root: '/w/django-basic',
      workspaceName: 'django-basic',
      trusted: true,
      fs: loadFixture('django-basic'),
    });
    const ids = result.findings.map((f) => f.id);
    expect(ids).toContain('django.debug-true');
    expect(ids).toContain('django.secret-key-unsafe');
    expect(ids).toContain('django.allowed-hosts-empty');
    expect(ids).toContain('django.migrations-missing');
    const debug = result.findings.find((f) => f.id === 'django.debug-true');
    expect(debug?.file).toBe('mysite/settings.py');
    expect(debug?.line).toBe(12);
  });
});
