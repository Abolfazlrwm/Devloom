import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function collectTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      out.push(...collectTsFiles(full));
    } else if (/\.ts$/.test(name)) {
      out.push(full);
    }
  }
  return out;
}

describe('architecture boundary', () => {
  it('src/core contains TypeScript files', () => {
    expect(collectTsFiles('src/core').length).toBeGreaterThan(0);
  });

  it('src/core never imports vscode or node built-ins', () => {
    for (const file of collectTsFiles('src/core')) {
      const source = readFileSync(file, 'utf8');
      expect(source, `${file} imports vscode`).not.toMatch(/from\s+['"]vscode['"]/);
      expect(source, `${file} requires vscode`).not.toMatch(/require\(['"]vscode['"]\)/);
      expect(
        source,
        `${file} imports a node builtin`,
      ).not.toMatch(/from\s+['"](node:)?(fs|path|os|child_process|process)['"]/);
    }
  });
});
