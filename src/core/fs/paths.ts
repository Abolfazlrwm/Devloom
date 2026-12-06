/**
 * Workspace-relative path resolution for references found inside files
 * (`extends` in tsconfig, `env_file` in Compose, ...).
 *
 * The analyzer only sees the workspace, so a reference that points outside
 * it cannot be verified either way. Such references resolve to `undefined`
 * and callers must treat them as unknown — never as "missing", which would
 * be a false positive (e.g. a monorepo package opened on its own whose
 * tsconfig extends `../../tsconfig.base.json`).
 */

/** True for POSIX-absolute, drive-letter, UNC and home-relative references. */
function isOutsideReference(ref: string): boolean {
  return ref.startsWith('/') || ref.startsWith('~') || /^[A-Za-z]:\//.test(ref);
}

/**
 * Resolves `ref` against the workspace-relative directory `base`.
 *
 * Backslashes are accepted as separators. Returns the normalized
 * workspace-relative path with forward slashes ('' for the root itself), or
 * `undefined` when the reference is absolute or climbs above the root.
 */
export function resolveWorkspacePath(base: string, ref: string): string | undefined {
  const normalizedRef = ref.replace(/\\/g, '/');
  if (isOutsideReference(normalizedRef)) return undefined;
  const joined = base === '' ? normalizedRef : `${base}/${normalizedRef}`;
  const stack: string[] = [];
  for (const segment of joined.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (stack.length === 0) return undefined;
      stack.pop();
      continue;
    }
    stack.push(segment);
  }
  return stack.join('/');
}

/** Workspace-relative directory containing `file` ('' at the root). */
export function dirnameOf(file: string): string {
  const slash = file.lastIndexOf('/');
  return slash < 0 ? '' : file.slice(0, slash);
}
