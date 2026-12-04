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
];
