import { readTextFile } from '../fs/read';
import type { FileReader, FrameworkDetection } from '../types';
import { parsePackageJson } from './packageJson';

interface FrameworkRule {
  id: string;
  name: string;
  /** npm dependency that proves the framework. */
  nodeDep?: string;
  /** Python dependency file line pattern. */
  requirementPattern?: RegExp;
  /** Python import pattern. */
  importPattern?: RegExp;
  /** Root file that proves the framework. */
  rootMarker?: string;
}

const RULES: FrameworkRule[] = [
  {
    id: 'django',
    name: 'Django',
    requirementPattern: /^\s*django\b/im,
    importPattern: /^\s*(?:from\s+django\b|import\s+django\b)/m,
    rootMarker: 'manage.py',
  },
  {
    id: 'flask',
    name: 'Flask',
    requirementPattern: /^\s*flask\b/im,
    importPattern: /^\s*(?:from\s+flask\b|import\s+flask\b)/m,
  },
  {
    id: 'fastapi',
    name: 'FastAPI',
    requirementPattern: /^\s*fastapi\b/im,
    importPattern: /^\s*(?:from\s+fastapi\b|import\s+fastapi\b)/m,
  },
  { id: 'express', name: 'Express', nodeDep: 'express' },
  { id: 'nestjs', name: 'NestJS', nodeDep: '@nestjs/core' },
  { id: 'next', name: 'Next.js', nodeDep: 'next' },
  { id: 'react', name: 'React', nodeDep: 'react' },
  { id: 'vue', name: 'Vue', nodeDep: 'vue' },
  { id: 'vite', name: 'Vite', nodeDep: 'vite' },
];

/** Python sources scanned for framework imports; keeps the analysis bounded. */
const MAX_PYTHON_FILES_TO_SCAN = 150;

const EVIDENCE_LIMIT = 5;

function addDetection(
  map: Map<string, FrameworkDetection>,
  rule: FrameworkRule,
  evidence: string,
): void {
  const existing = map.get(rule.id);
  if (existing) {
    if (!existing.evidence.includes(evidence) && existing.evidence.length < EVIDENCE_LIMIT) {
      existing.evidence.push(evidence);
    }
    return;
  }
  map.set(rule.id, { id: rule.id, name: rule.name, evidence: [evidence] });
}

/**
 * Detects frameworks from manifests, dependency files and bounded Python
 * import scanning. Pure read-only analysis: nothing is executed.
 */
export async function detectFrameworks(
  files: string[],
  fs: FileReader,
  maxReadChars: number,
): Promise<FrameworkDetection[]> {
  const map = new Map<string, FrameworkDetection>();
  const rootFiles = new Set(files.filter((f) => !f.includes('/')));

  if (rootFiles.has('package.json')) {
    const pkgText = await readTextFile(fs, 'package.json', { maxChars: maxReadChars });
    const parsed = pkgText ? parsePackageJson(pkgText) : undefined;
    if (parsed) {
      const deps = { ...parsed.dependencies, ...parsed.devDependencies };
      for (const rule of RULES) {
        if (rule.nodeDep !== undefined && deps[rule.nodeDep] !== undefined) {
          addDetection(map, rule, 'package.json');
        }
      }
    }
  }

  for (const rule of RULES) {
    if (rule.rootMarker !== undefined && rootFiles.has(rule.rootMarker)) {
      addDetection(map, rule, rule.rootMarker);
    }
  }

  const requirementFiles = ['requirements.txt', 'pyproject.toml'].filter((f) => rootFiles.has(f));
  for (const depFile of requirementFiles) {
    const text = await readTextFile(fs, depFile, { maxChars: maxReadChars });
    if (!text) continue;
    for (const rule of RULES) {
      if (rule.requirementPattern?.test(text)) {
        addDetection(map, rule, depFile);
      }
    }
  }

  const pythonFiles = files.filter((f) => f.endsWith('.py')).slice(0, MAX_PYTHON_FILES_TO_SCAN);
  for (const pythonFile of pythonFiles) {
    const text = await readTextFile(fs, pythonFile, { maxChars: maxReadChars });
    if (!text) continue;
    for (const rule of RULES) {
      if (rule.importPattern?.test(text)) {
        addDetection(map, rule, pythonFile);
      }
    }
  }

  return [...map.values()];
}
