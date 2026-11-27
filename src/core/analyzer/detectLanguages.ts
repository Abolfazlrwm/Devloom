import type { LanguageDetection } from '../types';

interface LanguageRule {
  id: string;
  name: string;
  /** Whether DEVLOOM runs checks for this language in 0.1.0. */
  supported: boolean;
  extensions: string[];
  /** Well-known file names that prove the language even without sources. */
  markers: string[];
}

const RULES: LanguageRule[] = [
  {
    id: 'python',
    name: 'Python',
    supported: true,
    extensions: ['.py'],
    markers: [
      'requirements.txt',
      'pyproject.toml',
      'setup.py',
      'setup.cfg',
      'Pipfile',
      'manage.py',
    ],
  },
  {
    id: 'javascript',
    name: 'JavaScript',
    supported: true,
    extensions: ['.js', '.cjs', '.mjs', '.jsx'],
    markers: ['package.json'],
  },
  {
    id: 'typescript',
    name: 'TypeScript',
    supported: true,
    extensions: ['.ts', '.tsx', '.mts', '.cts'],
    markers: ['tsconfig.json', 'tsconfig.base.json'],
  },
  { id: 'go', name: 'Go', supported: false, extensions: ['.go'], markers: ['go.mod'] },
  { id: 'rust', name: 'Rust', supported: false, extensions: ['.rs'], markers: ['Cargo.toml'] },
  {
    id: 'java',
    name: 'Java',
    supported: false,
    extensions: ['.java'],
    markers: ['pom.xml', 'build.gradle', 'build.gradle.kts'],
  },
  { id: 'csharp', name: 'C#', supported: false, extensions: ['.cs'], markers: [] },
  { id: 'ruby', name: 'Ruby', supported: false, extensions: ['.rb'], markers: ['Gemfile'] },
  { id: 'php', name: 'PHP', supported: false, extensions: ['.php'], markers: ['composer.json'] },
];

const MAX_EVIDENCE = 5;

function basename(path: string): string {
  const parts = path.split('/');
  return parts[parts.length - 1] ?? path;
}

/**
 * Detects languages from the walked file list. Languages without DEVLOOM
 * support in 0.1.0 are reported with `supported: false` and never receive
 * checks; they only appear in the overview and reports.
 */
export function detectLanguages(files: string[]): LanguageDetection[] {
  const detections: LanguageDetection[] = [];
  for (const rule of RULES) {
    const evidence: string[] = [];
    for (const file of files) {
      if (evidence.length >= MAX_EVIDENCE) break;
      const name = basename(file);
      if (rule.markers.includes(name) || rule.extensions.some((ext) => name.endsWith(ext))) {
        evidence.push(file);
      }
    }
    if (evidence.length > 0) {
      detections.push({ id: rule.id, name: rule.name, evidence, supported: rule.supported });
    }
  }
  return detections;
}
