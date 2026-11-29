import { readTextFile } from '../../fs/read';
import { parseJsonc } from '../jsonc';
import type { Check, Finding, ProjectContext, FileReader } from '../../types';

const TSCONFIG_FILE = /(^|\/)tsconfig(\.[^/]+)?\.json$/;

const TS_FILES = /\.tsx?$/;

/** Legacy compiler targets that predate widely supported runtimes. */
const LEGACY_TARGETS = new Set(['es5', 'es6', 'es2015', 'es2016', 'es2017']);

/** Directories frameworks generate at build time; never judged. */
const GENERATED_DIRS =
  /(^|\/)(\.nuxt|\.output|\.next|\.svelte-kit|\.turbo|\.astro|dist|build|out|coverage)\//;

interface TsConfig {
  compilerOptions?: Record<string, unknown>;
  extends?: string | string[];
  include?: string[];
  exclude?: string[];
  references?: ReadonlyArray<{ path: string }>;
}

function lineOf(content: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (content.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

/** 1-based line of the "strict" key, falling back to compilerOptions. */
function strictLine(content: string): number {
  const strict = content.indexOf('"strict"');
  if (strict >= 0) return lineOf(content, strict);
  const options = content.indexOf('compilerOptions');
  return lineOf(content, options >= 0 ? options : 0);
}

function configFiles(ctx: ProjectContext): string[] {
  return ctx.files.filter((f) => TSCONFIG_FILE.test(f) && f.split('/').length <= 3);
}

function isTypeScriptProject(ctx: ProjectContext): Promise<boolean> {
  const hasTsFiles = ctx.files.some((f) => TS_FILES.test(f));
  if (hasTsFiles) return Promise.resolve(true);
  // No .ts files, but a tsconfig still counts: configs are often the only
  // committed evidence of a TS toolchain.
  return Promise.resolve(configFiles(ctx).length > 0);
}

function asStringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string');
  if (typeof value === 'string') return [value];
  return [];
}

function extendsPaths(cfg: TsConfig): string[] {
  return asStringArray(cfg.extends);
}

/**
 * Resolves an `extends` reference to a workspace-relative candidate list.
 * Node convention: extension-less paths resolve to `<path>.json` and
 * `<path>/tsconfig.json`; references that already end in `.json` are used
 * as-is; npm package references (no leading ./ or ../) are skipped because
 * DEVLOOM cannot read node_modules reliably.
 */
function extendsCandidates(ref: string, fromFile: string): { local: string[]; external: boolean } {
  if (!ref.startsWith('./') && !ref.startsWith('../')) {
    return { local: [], external: true };
  }
  const base = fromFile.includes('/') ? fromFile.slice(0, fromFile.lastIndexOf('/')) : '';
  const joined = resolveRelative(base, ref);
  const local = ref.endsWith('.json')
    ? [joined, `${joined}/tsconfig.json`]
    : [`${joined}.json`, `${joined}/tsconfig.json`];
  return { local, external: false };
}

function resolveRelative(base: string, ref: string): string {
  const parts = (base ? `${base}/` : '') + ref;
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

/**
 * Resolves the effective `strict` value by following local `extends` chains
 * (up to 5 hops). External npm references cannot be read, so a chain that
 * leaves the workspace returns "unknown" and callers stay silent instead of
 * guessing; a fully readable chain with no "strict" anywhere is "known off".
 */
async function resolveStrict(
  file: string,
  fs: FileReader,
  maxChars: number,
  visited = new Set<string>(),
): Promise<{ value: unknown; known: boolean }> {
  if (visited.has(file) || visited.size >= 5) return { value: undefined, known: false };
  visited.add(file);
  const content = await readTextFile(fs, file, { maxChars });
  if (content === undefined) return { value: undefined, known: false };
  const { value } = parseJsonc(content);
  if (value === undefined) return { value: undefined, known: false };
  const cfg = value as TsConfig;
  if (cfg.compilerOptions !== undefined && 'strict' in cfg.compilerOptions) {
    return { value: (cfg.compilerOptions as Record<string, unknown>).strict, known: true };
  }
  const refs = extendsPaths(cfg);
  if (refs.length === 0) return { value: undefined, known: true };
  for (const ref of refs) {
    const { local, external } = extendsCandidates(ref, file);
    if (external) return { value: undefined, known: false };
    for (const candidate of local) {
      if (await fs.exists(candidate)) {
        const result = await resolveStrict(candidate, fs, maxChars, visited);
        if (result.known) return result;
      }
    }
  }
  // Every local reference was unreadable: treat as unknown.
  return { value: undefined, known: false };
}

/**
 * TypeScript configuration checks. tsconfig files are parsed with a tolerant
 * JSONC reader; DEVLOOM never invokes the compiler.
 */
export const tsconfigChecks: readonly Check[] = [
  {
    id: 'tsconfig.missing',
    run: async (ctx) => {
      if (!(await isTypeScriptProject(ctx))) return [];
      if (configFiles(ctx).length > 0) return [];
      const findings: Finding[] = [];
      const tsFiles = ctx.files.filter((f) => TS_FILES.test(f)).length;
      findings.push({
        id: 'tsconfig.missing',
        severity: 'warning',
        category: 'tooling',
        title: 'TypeScript files exist but no tsconfig.json was found',
        detail: `${tsFiles} TypeScript file${tsFiles === 1 ? '' : 's'} ${
          tsFiles === 1 ? 'was' : 'were'
        } found without any tsconfig.json. The compiler defaults (non-strict, ES5 output) will apply silently.`,
        fix: {
          description: 'Add a strict tsconfig.json to the workspace root.',
          text: JSON.stringify(
            {
              compilerOptions: {
                strict: true,
                target: 'ES2022',
                module: 'NodeNext',
                moduleResolution: 'NodeNext',
                esModuleInterop: true,
                skipLibCheck: true,
                forceConsistentCasingInFileNames: true,
              },
            },
            null,
            2,
          ),
        },
      });
      return findings;
    },
  },
  {
    id: 'tsconfig.strict-off',
    run: async (ctx, fs) => {
      if (!(await isTypeScriptProject(ctx))) return [];
      const findings: Finding[] = [];
      for (const file of configFiles(ctx)) {
        const content = await readTextFile(fs, file, { maxChars: ctx.config.maxReadChars });
        if (content === undefined) continue;
        const { value, error } = parseJsonc(content);
        if (value === undefined) {
          findings.push({
            id: 'tsconfig.parse-failed',
            severity: 'warning',
            category: 'tooling',
            title: `Cannot parse ${file}`,
            detail: `DEVLOOM could not read this TypeScript config as JSONC: ${error ?? 'parse error'}. The file may be malformed or generated.`,
            file,
            line: 1,
          });
          continue;
        }
        // Shared "base" configs are judged through the entry configs that
        // extend them, not on their own.
        if (file.endsWith('tsconfig.base.json')) continue;
        const cfg = value as TsConfig;
        const declaresStrict = cfg.compilerOptions !== undefined && 'strict' in cfg.compilerOptions;
        const effective = declaresStrict
          ? { value: (cfg.compilerOptions as Record<string, unknown>).strict, known: true }
          : await resolveStrict(file, fs, ctx.config.maxReadChars);
        // Unknown means the chain leads outside the workspace (an npm shared
        // config); DEVLOOM stays silent instead of guessing.
        if (!effective.known) continue;
        if (effective.value === true) continue;
        findings.push({
          id: 'tsconfig.strict-off',
          severity: 'warning',
          category: 'tooling',
          title: declaresStrict
            ? `"strict" is explicitly disabled in ${file}`
            : `"strict" is not enabled in ${file}`,
          detail:
            'Without "strict": true the compiler accepts implicit any, silently nullable types and unchecked index access.',
          file,
          line: strictLine(content),
          fix: {
            description: 'Enable strict mode in this config.',
            text: '"strict": true',
          },
        });
      }
      return findings;
    },
  },
  {
    id: 'tsconfig.extends-missing',
    run: async (ctx, fs) => {
      if (!(await isTypeScriptProject(ctx))) return [];
      const findings: Finding[] = [];
      for (const file of configFiles(ctx)) {
        const content = await readTextFile(fs, file, { maxChars: ctx.config.maxReadChars });
        if (content === undefined) continue;
        const { value } = parseJsonc(content);
        if (value === undefined) continue;
        const cfg = value as TsConfig;
        for (const ref of extendsPaths(cfg)) {
          const { local, external } = extendsCandidates(ref, file);
          if (external) continue;
          // Frameworks like Nuxt generate the extends target at build time
          // (.nuxt/tsconfig.json); its absence in the repo is expected.
          if (local.every((candidate) => GENERATED_DIRS.test(candidate))) continue;
          let found = false;
          for (const candidate of local) {
            if (ctx.files.includes(candidate)) {
              found = true;
              break;
            }
            if (await fs.exists(candidate)) {
              found = true;
              break;
            }
          }
          if (!found) {
            findings.push({
              id: 'tsconfig.extends-missing',
              severity: 'error',
              category: 'tooling',
              title: `${file} extends a config that does not exist`,
              detail: `The "extends" reference "${ref}" resolves to ${local
                .map((c) => `"${c}"`)
                .join(' or ')}, neither of which exists in the workspace.`,
              file,
              line: lineOf(content, Math.max(0, content.indexOf('"extends"'))),
              fix: {
                description: 'Fix the extends path or create the referenced file.',
              },
            });
          }
        }
      }
      return findings;
    },
  },
  {
    id: 'tsconfig.include-missing',
    run: async (ctx, fs) => {
      if (!(await isTypeScriptProject(ctx))) return [];
      const findings: Finding[] = [];
      for (const file of configFiles(ctx)) {
        const content = await readTextFile(fs, file, { maxChars: ctx.config.maxReadChars });
        if (content === undefined) continue;
        const { value } = parseJsonc(content);
        if (value === undefined) continue;
        const cfg = value as TsConfig;
        const base = file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '';
        for (const pattern of asStringArray(cfg.include)) {
          if (pattern.includes('*') || pattern.includes('?')) continue; // globs may match later
          const target = resolveRelative(base, pattern);
          const candidates = [target, `${target}.ts`, `${target}/index.ts`];
          let found = false;
          for (const candidate of candidates) {
            if (ctx.files.includes(candidate) || (await fs.exists(candidate))) {
              found = true;
              break;
            }
          }
          // A directory mentioned by include is satisfied by any file inside it.
          if (!found && ctx.files.some((f) => f.startsWith(`${target}/`))) found = true;
          if (!found) {
            findings.push({
              id: 'tsconfig.include-missing',
              severity: 'warning',
              category: 'tooling',
              title: `An entry in the "include" list of ${file} matches nothing`,
              detail: `"${pattern}" resolves to "${target}", which does not exist, so this config compiles nothing.`,
              file,
              line: lineOf(content, Math.max(0, content.indexOf('"include"'))),
              fix: {
                description: 'Point the include entry at an existing directory or file.',
              },
            });
          }
        }
      }
      return findings;
    },
  },
  {
    id: 'tsconfig.target-legacy',
    run: async (ctx, fs) => {
      if (!(await isTypeScriptProject(ctx))) return [];
      const findings: Finding[] = [];
      for (const file of configFiles(ctx)) {
        const content = await readTextFile(fs, file, { maxChars: ctx.config.maxReadChars });
        if (content === undefined) continue;
        const { value } = parseJsonc(content);
        if (value === undefined) continue;
        const cfg = value as TsConfig;
        const target = cfg.compilerOptions?.target;
        if (typeof target !== 'string') continue;
        if (!LEGACY_TARGETS.has(target.toLowerCase())) continue;
        findings.push({
          id: 'tsconfig.target-legacy',
          severity: 'hint',
          category: 'tooling',
          title: `Legacy "target": "${target}" in ${file}`,
          detail:
            'Targets older than ES2018 produce larger downlevelled output and disable modern syntax checks; every maintained Node.js and browser runtime supports ES2018+.',
          file,
          line: lineOf(content, Math.max(0, content.indexOf('"target"'))),
          fix: {
            description: 'Consider a modern target.',
            text: '"target": "ES2022"',
          },
        });
      }
      return findings;
    },
  },
];
