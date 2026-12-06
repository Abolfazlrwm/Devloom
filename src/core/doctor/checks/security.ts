import { readTextFile } from '../../fs/read';
import { shellQuote } from '../../shell';
import type { Check, Finding } from '../../types';

/**
 * Credential-material checks no other round covers: private keys and npm
 * registry tokens sitting in the workspace. Findings name files and key
 * NAMES only — token and key values are never read into findings, reports
 * or fixes, mirroring the .env rule in the environment round.
 */

/** Filenames that are private credentials by convention — no content check needed. */
const CREDENTIAL_FILES =
  /(?:^|\/)(?:id_rsa|id_dsa|id_ecdsa|id_ed25519|\.htpasswd|\.git-credentials)$|(?:^|\/)[^/]*\.(?:p12|pfx|keystore|jks)$/i;

/** Ambiguous extensions: only a key when the content confirms it. */
const MAYBE_KEY_FILES = /(?:^|\/)[^/]*\.(?:pem|key)$/i;

const PRIVATE_KEY_HEADER = /-----BEGIN [A-Z ]*PRIVATE KEY-----/;

const NPMRC_AUTH =
  /(?:^|\n)\s*(?:\/\/[^\n=]*\/)?(?:_authToken|_password)\s*=|(?:^|\n)\s*[^\n=]*:_authToken\s*=/;

/** Public-key siblings that must never be flagged. */
const PUBLIC_KEY = /\.pub$/i;

function isVendored(path: string): boolean {
  return path.includes('node_modules/') || path.includes('vendor/');
}

export const securityChecks: readonly Check[] = [
  {
    id: 'security.credential-file-tracked',
    run: async (ctx, fs) => {
      const findings: Finding[] = [];
      for (const file of ctx.files) {
        if (isVendored(file) || PUBLIC_KEY.test(file)) continue;
        const strong = CREDENTIAL_FILES.test(file);
        const soft = !strong && MAYBE_KEY_FILES.test(file);
        if (!strong && !soft) continue;
        if (soft && ctx.trusted) {
          const content = await readTextFile(fs, file, { maxChars: ctx.config.maxReadChars });
          if (content === undefined || !PRIVATE_KEY_HEADER.test(content)) continue;
          findings.push({
            id: 'security.credential-file-tracked',
            severity: 'error',
            category: 'security',
            title: `"${file}" is a private key`,
            detail:
              'The file starts with a "-----BEGIN ... PRIVATE KEY-----" block: it holds a live private key, not a public certificate. Anyone who can read this folder can impersonate whatever the key authenticates, and once it lands in git history, deleting the file is not enough.',
            file,
            fix: {
              description: 'Rotate the key, remove the file from git, and ignore its kind.',
              text: `git rm --cached -- ${shellQuote(file)}\n# Then rotate the credential everywhere it is used,\n# add the file pattern to .gitignore, and commit the removal.`,
            },
          });
          continue;
        }
        if (soft) {
          findings.push({
            id: 'security.credential-file-tracked',
            severity: 'warning',
            category: 'security',
            title: `"${file}" might be a private key`,
            detail:
              'The file name suggests a private key, but DEVLOOM does not read file contents in untrusted workspaces, so it could not verify whether this is a key or a harmless certificate. Check it manually.',
            file,
            fix: {
              description:
                'Verify the file; if it is a private key, rotate it and remove it from git.',
              text: `head -n 1 -- ${shellQuote(file)}   # "-----BEGIN ... PRIVATE KEY-----" means rotate and remove`,
            },
          });
          continue;
        }
        findings.push({
          id: 'security.credential-file-tracked',
          severity: 'error',
          category: 'security',
          title: `"${file}" looks like committed credential material`,
          detail:
            'Files like id_rsa, .p12, .pfx, .htpasswd or .git-credentials carry live credentials. Anyone with repository access inherits them, and git history keeps them forever — removing the file from HEAD does not remove the secret.',
          file,
          fix: {
            description: 'Rotate the credential, remove the file from git, and ignore its kind.',
            text: `git rm --cached -- ${shellQuote(file)}\n# Then rotate the credential everywhere it is used,\n# add the file pattern to .gitignore, and commit the removal.`,
          },
        });
      }
      return findings;
    },
  },
  {
    id: 'security.npmrc-auth-token',
    run: async (ctx, fs) => {
      if (!ctx.trusted) return [];
      const files = ctx.files.filter((f) => /(?:^|\/)\.npmrc$/.test(f) && !isVendored(f));
      const findings: Finding[] = [];
      for (const file of files) {
        const content = await readTextFile(fs, file, { maxChars: ctx.config.maxReadChars });
        if (content === undefined || !NPMRC_AUTH.test(content)) continue;
        findings.push({
          id: 'security.npmrc-auth-token',
          severity: 'error',
          category: 'security',
          title: `"${file}" contains a registry auth token`,
          detail:
            'A literal publish token in .npmrc grants whoever can read this folder the right to publish packages under your name, and in CI logs it is one careless echo away from leaking. npm reads the token from an environment variable, so the file itself can stay token-free.',
          file,
          fix: {
            description: 'Replace the literal token with the ${NPM_TOKEN} environment variable.',
            text: '// registry.npmjs.org/:_authToken=${NPM_TOKEN}',
          },
        });
      }
      return findings;
    },
  },
];
