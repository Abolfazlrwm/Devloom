import { parse as parseYaml } from 'yaml';
import { readTextFile } from '../../fs/read';
import type { Check, Finding, ProjectContext } from '../../types';

const COMPOSE_FILE = /(^|\/)(docker-)?compose([^/]*)\.(ya?ml)$/;

/** Services that must never publish ports on all interfaces. */
const INTERNAL_IMAGES =
  /(postgres|mysql|mariadb|redis|memcached|mongo|clickhouse|elasticsearch| rabbitmq|mssql|cockroach)/i;

/** Environment variable names that look like credentials. */
const SECRET_KEYS = /(password|passwd|secret|token|key|credential|passphrase)/i;

interface ComposeService {
  image?: string;
  build?: unknown;
  ports?: unknown;
  environment?: unknown;
  env_file?: unknown;
}

interface ComposeFile {
  version?: unknown;
  services?: Record<string, ComposeService>;
}

function composeFiles(ctx: ProjectContext): string[] {
  // Compose files anywhere in the first three levels; deeper nesting is
  // usually vendored or generated content.
  return ctx.files.filter(
    (f) => COMPOSE_FILE.test(f) && f.split('/').length <= 3 && !f.includes('node_modules'),
  );
}

function lineOf(content: string, needle: string): number {
  const idx = content.indexOf(needle);
  if (idx < 0) return 1;
  let line = 1;
  for (let i = 0; i < idx; i += 1) {
    if (content.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function asPortStrings(ports: unknown): string[] {
  if (!Array.isArray(ports)) return [];
  return ports
    .map((entry): string => {
      if (typeof entry === 'string') return entry;
      if (typeof entry === 'number') return String(entry);
      if (entry !== null && typeof entry === 'object') {
        const target = entry as { published?: unknown; target?: unknown };
        const published = target.published;
        if (published !== undefined) return `${String(published)}:${String(target.target)}`;
        return String(target.target);
      }
      return '';
    })
    .filter((entry) => entry !== '');
}

function asEnvEntries(environment: unknown): Array<{ key: string; value: string }> {
  if (Array.isArray(environment)) {
    return environment.flatMap((entry): Array<{ key: string; value: string }> => {
      if (typeof entry !== 'string') return [];
      const eq = entry.indexOf('=');
      if (eq <= 0) return [];
      return [{ key: entry.slice(0, eq), value: entry.slice(eq + 1) }];
    });
  }
  if (environment !== null && typeof environment === 'object') {
    return Object.entries(environment as Record<string, unknown>).map(([key, value]) => ({
      key,
      value: value === null || value === undefined ? '' : String(value),
    }));
  }
  return [];
}

function asEnvFiles(envFile: unknown): Array<{ path: string; required: boolean }> {
  const entries = Array.isArray(envFile) ? envFile : envFile === undefined ? [] : [envFile];
  return entries.flatMap((entry): Array<{ path: string; required: boolean }> => {
    if (typeof entry === 'string') return [{ path: entry, required: true }];
    if (entry !== null && typeof entry === 'object') {
      const ref = entry as { path?: unknown; required?: unknown };
      if (typeof ref.path === 'string') {
        return [{ path: ref.path, required: ref.required !== false }];
      }
    }
    return [];
  });
}

/** Parses compose YAML defensively: broken or templated files yield null. */
function safeParseCompose(content: string): ComposeFile | null {
  try {
    const parsed = parseYaml(content);
    if (parsed === null || typeof parsed !== 'object') return null;
    return parsed as ComposeFile;
  } catch {
    return null;
  }
}

/** `${VAR}` and `$$VAR` are interpolations, not hardcoded values. */
function isInterpolated(value: string): boolean {
  return value.includes('${') || value.includes('$$') || value.trim() === '';
}

/**
 * Docker Compose checks. Files are parsed with a real YAML parser; templated
 * or malformed files degrade to a single informational notice instead of
 * crashing the analysis. DEVLOOM never runs docker commands.
 */
export const dockerComposeChecks: readonly Check[] = [
  {
    id: 'compose.version-deprecated',
    run: async (ctx, fs) => {
      const findings: Finding[] = [];
      for (const file of composeFiles(ctx)) {
        const content = await readTextFile(fs, file, { maxChars: ctx.config.maxReadChars });
        if (content === undefined) continue;
        const parsed = safeParseCompose(content);
        if (parsed === null) continue;
        if (parsed.version === undefined) continue;
        findings.push({
          id: 'compose.version-deprecated',
          severity: 'warning',
          category: 'tooling',
          title: `The top-level "version" key is obsolete in ${file}`,
          detail:
            'Compose v2 ignores it and the Docker CLI prints a deprecation warning. The Compose Specification made it obsolete — remove the key.',
          file,
          line: lineOf(content, 'version'),
          fix: {
            description: 'Delete the "version" line from this file.',
          },
        });
      }
      return findings;
    },
  },
  {
    id: 'compose.image-untagged',
    run: async (ctx, fs) => {
      const findings: Finding[] = [];
      for (const file of composeFiles(ctx)) {
        const content = await readTextFile(fs, file, { maxChars: ctx.config.maxReadChars });
        if (content === undefined) continue;
        const parsed = safeParseCompose(content);
        if (parsed === null) continue;
        const services = parsed.services;
        if (services === undefined || typeof services !== 'object') continue;
        for (const [name, service] of Object.entries(services)) {
          const image = service?.image;
          if (typeof image !== 'string') continue;
          // A service with a build section uses "image" only to tag its own
          // build output; pinning does not apply to it.
          if (service?.build !== undefined && service?.build !== null) continue;
          const tag = image.slice(image.lastIndexOf(':') + 1);
          const isDigest = image.includes('@sha256:');
          const hasTag = image.includes(':') && !image.includes('@') && tag !== image;
          if (isDigest) continue;
          if (hasTag && tag !== 'latest') continue;
          findings.push({
            id: 'compose.image-untagged',
            severity: 'warning',
            category: 'dependencies',
            title: `Service "${name}" uses an unpinned image`,
            detail: `Image "${image}" has no tag${tag === 'latest' ? ' (or uses :latest)' : ''}, so "docker compose pull" may fetch a different build on every deploy.`,
            file,
            line: lineOf(content, `image: ${image}`),
            fix: {
              description: 'Pin an explicit major version tag.',
              text: `image: ${image.includes(':') ? image : `${image}:1`}`,
            },
          });
        }
      }
      return findings;
    },
  },
  {
    id: 'compose.port-public',
    run: async (ctx, fs) => {
      const findings: Finding[] = [];
      for (const file of composeFiles(ctx)) {
        const content = await readTextFile(fs, file, { maxChars: ctx.config.maxReadChars });
        if (content === undefined) continue;
        const parsed = safeParseCompose(content);
        if (parsed === null) continue;
        const services = parsed.services;
        if (services === undefined || typeof services !== 'object') continue;
        for (const [name, service] of Object.entries(services)) {
          const image = typeof service?.image === 'string' ? service.image : '';
          if (!INTERNAL_IMAGES.test(image)) continue;
          for (const port of asPortStrings(service?.ports)) {
            // "5432:5432" publishes on all interfaces; "127.0.0.1:5432:5432"
            // is loopback-only; a bare "5432" publishes nothing.
            const parts = port.split(':');
            const hostPart = parts.length >= 3 ? parts[0] : parts.length === 2 ? '' : 'none';
            const boundPublicly = hostPart === '' || hostPart === '0.0.0.0' || hostPart === '::';
            if (hostPart === 'none') continue;
            if (!boundPublicly) continue;
            const containerPort = port.split(':').pop() ?? port;
            findings.push({
              id: 'compose.port-public',
              severity: 'warning',
              category: 'security',
              title: `Database service "${name}" publishes a port on all interfaces`,
              detail: `The mapping "${port}" binds ${containerPort} to 0.0.0.0. On Linux this exposes the database to the local network, and on cloud hosts to the internet.`,
              file,
              line: lineOf(content, port.length > 3 ? port : `-${containerPort}`),
              fix: {
                description: 'Bind the database to loopback only.',
                text: `ports:\n  - "127.0.0.1:${containerPort}:${containerPort}"`,
              },
            });
          }
        }
      }
      return findings;
    },
  },
  {
    id: 'compose.env-secret-hardcoded',
    run: async (ctx, fs) => {
      const findings: Finding[] = [];
      for (const file of composeFiles(ctx)) {
        const content = await readTextFile(fs, file, { maxChars: ctx.config.maxReadChars });
        if (content === undefined) continue;
        const parsed = safeParseCompose(content);
        if (parsed === null) continue;
        const services = parsed.services;
        if (services === undefined || typeof services !== 'object') continue;
        for (const [name, service] of Object.entries(services)) {
          for (const entry of asEnvEntries(service?.environment)) {
            if (!SECRET_KEYS.test(entry.key)) continue;
            if (isInterpolated(entry.value)) continue;
            findings.push({
              id: 'compose.env-secret-hardcoded',
              severity: 'error',
              category: 'security',
              title: `Hardcoded credential in service "${name}"`,
              detail: `The environment variable "${entry.key}" is set to a literal value inside ${file}. Anyone with repository access can read it.`,
              file,
              line: lineOf(content, entry.key),
              fix: {
                description: 'Move the value into an .env file and interpolate it.',
                text: `${entry.key}=\${${entry.key.toUpperCase()}}`,
              },
            });
          }
        }
      }
      return findings;
    },
  },
  {
    id: 'compose.env-file-missing',
    run: async (ctx, fs) => {
      const findings: Finding[] = [];
      for (const file of composeFiles(ctx)) {
        const content = await readTextFile(fs, file, { maxChars: ctx.config.maxReadChars });
        if (content === undefined) continue;
        const parsed = safeParseCompose(content);
        if (parsed === null) continue;
        const services = parsed.services;
        if (services === undefined || typeof services !== 'object') continue;
        const base = file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '';
        for (const [name, service] of Object.entries(services)) {
          for (const ref of asEnvFiles(service?.env_file)) {
            if (!ref.required) continue;
            const target = resolveFrom(base, ref.path);
            if (ctx.files.includes(target)) continue;
            if (await fs.exists(target)) continue;
            findings.push({
              id: 'compose.env-file-missing',
              severity: 'error',
              category: 'dependencies',
              title: `Service "${name}" references a missing env file`,
              detail: `"${ref.path}" (resolved to "${target}") does not exist in the workspace, so "docker compose up" fails or silently skips this file.`,
              file,
              line: lineOf(content, ref.path),
              fix: {
                description: 'Create the file or mark it optional with required: false.',
              },
            });
          }
        }
      }
      return findings;
    },
  },
  {
    id: 'compose.parse-failed',
    run: async (ctx, fs) => {
      const findings: Finding[] = [];
      for (const file of composeFiles(ctx)) {
        const content = await readTextFile(fs, file, { maxChars: ctx.config.maxReadChars });
        if (content === undefined) continue;
        try {
          parseYaml(content);
        } catch {
          findings.push({
            id: 'compose.parse-failed',
            severity: 'info',
            category: 'tooling',
            title: `DEVLOOM could not parse ${file} as YAML`,
            detail:
              'The file may be a template (Jinja, Go templates) or contain syntax errors; the other Compose checks skipped it.',
            file,
            line: 1,
          });
        }
      }
      return findings;
    },
  },
];

function resolveFrom(base: string, ref: string): string {
  const parts = `${base ? `${base}/` : ''}${ref}`;
  const stack: string[] = [];
  for (const segment of parts.split('/')) {
    if (segment === '.' || segment === '') continue;
    if (segment === '..') {
      stack.pop();
      continue;
    }
    stack.push(segment);
  }
  return stack.join('/');
}
