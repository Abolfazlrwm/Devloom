import { describe, expect, it } from 'vitest';
import { detectLanguages } from '../src/core/analyzer/detectLanguages';
import { DEFAULT_ANALYSIS_CONFIG } from '../src/core/types';
import { walkFiles } from '../src/core/fs/walk';
import { loadFixture } from './helpers/fixtures';

async function walkFixture(name: string): Promise<string[]> {
  const fs = loadFixture(name);
  const result = await walkFiles(fs, {
    excluded: DEFAULT_ANALYSIS_CONFIG.excluded,
    maxFiles: 5000,
  });
  return result.files;
}

describe('detectLanguages', () => {
  it('detects Python in the django-basic fixture', async () => {
    const detections = detectLanguages(await walkFixture('django-basic'));
    const python = detections.find((d) => d.id === 'python');
    expect(python).toBeDefined();
    expect(python?.supported).toBe(true);
    expect(python?.evidence).toContain('manage.py');
    expect(python?.evidence).toContain('requirements.txt');
  });

  it('detects JavaScript (not TypeScript) in the node-basic fixture', async () => {
    const detections = detectLanguages(await walkFixture('node-basic'));
    expect(detections.find((d) => d.id === 'javascript')).toBeDefined();
    expect(detections.find((d) => d.id === 'typescript')).toBeUndefined();
  });

  it('detects TypeScript from tsconfig and sources', () => {
    const detections = detectLanguages(['tsconfig.json', 'src/index.ts', 'src/app.tsx']);
    const ts = detections.find((d) => d.id === 'typescript');
    expect(ts).toBeDefined();
    expect(ts?.evidence).toEqual(['tsconfig.json', 'src/index.ts', 'src/app.tsx']);
  });

  it('reports unsupported ecosystems as detected-only', () => {
    const detections = detectLanguages(['go.mod', 'main.go', 'Cargo.toml', 'src/lib.rs']);
    expect(detections.find((d) => d.id === 'go')?.supported).toBe(false);
    expect(detections.find((d) => d.id === 'rust')?.supported).toBe(false);
  });

  it('returns nothing for empty workspaces', () => {
    expect(detectLanguages(['notes.txt'])).toEqual([]);
  });
});
