import { readTextFile } from '../../fs/read';
import type { Check, Finding, ProjectContext } from '../../types';

/**
 * Container checks that do not belong to Compose: the image build itself.
 *
 * The doctor only reads Dockerfiles; it never runs or builds anything.
 * Like every fix here, the suggested `.dockerignore` is a copy-only
 * preview — DEVLOOM never writes it to disk.
 */

const DOCKERFILE = /(^|\/)Dockerfile(?:\.[^/]+)?$/i;

function dockerfiles(ctx: ProjectContext): string[] {
  // Dockerfiles anywhere in the first three levels; deeper nesting is
  // usually vendored or generated content.
  return ctx.files.filter((f) => DOCKERFILE.test(f) && f.split('/').length <= 3);
}

function siblingDir(file: string): string {
  const slash = file.lastIndexOf('/');
  return slash === -1 ? '' : file.slice(0, slash);
}

/** Starter .dockerignore entries tailored to the detected stack. */
function starterEntries(ctx: ProjectContext): string[] {
  return [
    '.git',
    '.github',
    ...(ctx.detections.languages.some((l) => l.id === 'javascript' || l.id === 'typescript')
      ? ['node_modules/', 'dist/', 'build/', 'coverage/']
      : []),
    ...(ctx.detections.languages.some((l) => l.id === 'python')
      ? ['__pycache__/', '.venv/', 'venv/', '*.pyc']
      : []),
    '.env',
    '.env.*',
    '*.log',
    '.DS_Store',
  ];
}

/**
 * Fires when a Dockerfile has no `.dockerignore` beside it (or at the
 * workspace root, which BuildKit also consults for `-f` builds from the
 * context root). The detail names `COPY . .` explicitly when the
 * Dockerfile copies the whole context, because that is how secrets and
 * junk end up inside the image.
 */
/** Environment variable names that look like credentials (parity with the Compose round). */
const ENV_SECRET_KEYS = /(password|passwd|secret|token|key|credential|passphrase)/i;

/** Splits the tag off an image reference. Digest pins are not tags; a registry port is not one either. */
function imageTag(image: string): string | undefined {
  if (image.includes('@')) return undefined;
  const firstSlash = image.indexOf('/');
  const colon = image.lastIndexOf(':');
  if (colon === -1) return undefined;
  if (firstSlash !== -1 && colon < firstSlash) return undefined;
  return image.slice(colon + 1);
}

export const containerChecks: readonly Check[] = [
  {
    id: 'container.dockerignore-missing',
    run: async (ctx, fs) => {
      const findings: Finding[] = [];
      for (const file of dockerfiles(ctx)) {
        const dir = siblingDir(file);
        const sibling = dir === '' ? '.dockerignore' : `${dir}/.dockerignore`;
        if (ctx.files.includes(sibling)) continue;
        if (ctx.files.includes('.dockerignore')) continue;
        if ((await fs.exists(sibling)) || (await fs.exists('.dockerignore'))) continue;

        const content = await readTextFile(fs, file, { maxChars: ctx.config.maxReadChars });
        // "COPY . ." — with or without flags like --chown — pulls the whole
        // build context into the image, which is where secrets leak.
        const copiesEverything =
          content !== undefined &&
          /^\s*COPY\s+(?:--[\w-]+(?:=\S+)?\s+)*\.\s+\.\s*$/im.test(content);
        const recommended = `${starterEntries(ctx).join('\n')}\n`;
        findings.push({
          id: 'container.dockerignore-missing',
          severity: 'warning',
          category: 'security',
          title: `No .dockerignore for ${file}`,
          detail: copiesEverything
            ? `${file} copies the whole build context into the image (COPY . .). Without a .dockerignore, .env files, node_modules and VCS history can all end up in the image layers, and the context upload gets slow.`
            : `No .dockerignore sits next to ${file}. The build context still ships .env files, dependency folders and editor junk, and any COPY of the context can bake them into the image.`,
          file,
          line: 1,
          fix: {
            description: `Create a .dockerignore next to ${file}, suited to the detected stack.`,
            text: recommended.trimEnd(),
            preview: {
              file: sibling,
              before: '',
              after: recommended,
              language: 'ignore',
            },
          },
        });
      }
      return findings;
    },
  },
  {
    id: 'container.latest-tag',
    run: async (ctx, fs) => {
      const findings: Finding[] = [];
      for (const file of dockerfiles(ctx)) {
        const content = await readTextFile(fs, file, { maxChars: ctx.config.maxReadChars });
        if (content === undefined) continue;
        const offenders: Array<{ line: number; image: string }> = [];
        const lines = content.split(/\r?\n/);
        for (let i = 0; i < lines.length; i += 1) {
          const match = /^\s*FROM\s+(?:--platform=\S+\s+)?(\S+)/i.exec(lines[i]);
          if (match === null) continue;
          const image = match[1];
          if (image.toLowerCase() === 'scratch' || image.includes('@')) continue;
          const tag = imageTag(image);
          if (tag !== undefined && tag.toLowerCase() !== 'latest') continue;
          offenders.push({ line: i + 1, image });
        }
        if (offenders.length === 0) continue;
        const pinned = offenders[0].image.replace(/:latest$/i, '');
        findings.push({
          id: 'container.latest-tag',
          severity: 'warning',
          category: 'security',
          title: `${file} builds from unpinned base images`,
          detail: `${offenders.map((o) => `line ${o.line}: ${o.image}`).join(', ')}. A moving base image changes under you: every rebuild can pull a different digest, and a supply-chain incident upstream ships straight into your image. Pin an exact version tag — or a digest for full reproducibility.`,
          file,
          line: offenders[0].line,
          fix: {
            description: 'Pin the base image to an exact version tag.',
            text: `FROM ${pinned}:<exact-version>   # pick the exact tag on the registry`,
          },
        });
      }
      return findings;
    },
  },
  {
    id: 'container.env-secret',
    run: async (ctx, fs) => {
      const findings: Finding[] = [];
      for (const file of dockerfiles(ctx)) {
        const content = await readTextFile(fs, file, { maxChars: ctx.config.maxReadChars });
        if (content === undefined) continue;
        const offenders: Array<{ line: number; key: string }> = [];
        const lines = content.split(/\r?\n/);
        for (let i = 0; i < lines.length; i += 1) {
          const match = /^\s*ENV\s+(.+)$/i.exec(lines[i]);
          if (match === null) continue;
          const rest = match[1];
          const pairs = [...rest.matchAll(/([A-Za-z_][A-Za-z0-9_]*)=(\S*)/g)];
          const entries: Array<{ key: string; value: string }> = [];
          if (pairs.length > 0) {
            for (const pair of pairs) entries.push({ key: pair[1], value: pair[2] });
          } else {
            const legacy = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s+(\S+)\s*$/.exec(rest);
            if (legacy !== null) entries.push({ key: legacy[1], value: legacy[2] });
          }
          for (const { key, value } of entries) {
            if (value.startsWith('$') || value.includes('${')) continue;
            if (!ENV_SECRET_KEYS.test(key)) continue;
            offenders.push({ line: i + 1, key });
          }
        }
        if (offenders.length === 0) continue;
        findings.push({
          id: 'container.env-secret',
          severity: 'warning',
          category: 'security',
          title: `${file} bakes what looks like a secret into the image`,
          detail: `${offenders.map((o) => `line ${o.line}: ${o.key}`).join(', ')}. ENV values live in the image configuration forever — visible to everyone who can pull the image, one docker inspect away — and cannot be rotated without a rebuild. Pass secrets at runtime instead.`,
          file,
          line: offenders[0].line,
          fix: {
            description: 'Remove the ENV secret and inject it at runtime.',
            text: "# remove the ENV line, then run with:\ndocker run --env-file .env <image>   # or your orchestrator's secret store",
          },
        });
      }
      return findings;
    },
  },
  {
    id: 'container.add-url',
    run: async (ctx, fs) => {
      const findings: Finding[] = [];
      for (const file of dockerfiles(ctx)) {
        const content = await readTextFile(fs, file, { maxChars: ctx.config.maxReadChars });
        if (content === undefined) continue;
        const lines = content.split(/\r?\n/);
        for (let i = 0; i < lines.length; i += 1) {
          const match = /^\s*ADD\s+(?:--[\w-]+(?:=\S+)?\s+)*https?:\/\/\S+/i.exec(lines[i]);
          if (match === null) continue;
          findings.push({
            id: 'container.add-url',
            severity: 'info',
            category: 'tooling',
            title: `${file} downloads a remote file with ADD (line ${i + 1})`,
            detail:
              'ADD with a remote URL skips the build cache (the download reruns on every build) and cannot verify checksums. A RUN curl step keeps the layer cache honest and lets you pin and verify the artifact.',
            file,
            line: i + 1,
            fix: {
              description: 'Download with curl in a RUN step instead, and verify the checksum.',
              text: 'RUN curl -fsSL "https://example.com/asset.tar.gz" --output asset.tar.gz \\\n  && echo "<sha256>  asset.tar.gz" | sha256sum -c -',
            },
          });
        }
      }
      return findings;
    },
  },
];
