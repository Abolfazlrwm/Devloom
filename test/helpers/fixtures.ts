import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { FakeFs } from './fakeFs';

/**
 * Loads a fixture directory from `test/fixtures` into an in-memory `FakeFs`.
 * Keys are workspace-relative POSIX paths, so fixtures behave identically on
 * Windows and Linux CI runners.
 */
export function loadFixture(name: string): FakeFs {
  const root = join(process.cwd(), 'test', 'fixtures', ...name.split('/'));
  const fs = new FakeFs();
  const visit = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        visit(full);
      } else {
        const rel = relative(root, full).split(sep).join('/');
        fs.addFile(rel, readFileSync(full, 'utf8'));
      }
    }
  };
  visit(root);
  return fs;
}
