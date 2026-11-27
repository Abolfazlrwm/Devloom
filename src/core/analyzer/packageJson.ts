/**
 * Best-effort parser for package.json content used by detection and checks.
 * Resolves `undefined` for anything that is not a JSON object.
 */
export interface PackageJsonSummary {
  name?: string;
  scripts: Record<string, string>;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  packageManager?: string;
}

export function parsePackageJson(text: string): PackageJsonSummary | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const record = raw as Record<string, unknown>;

  const asRecord = (value: unknown): Record<string, string> => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
    const out: Record<string, string> = {};
    for (const [key, dep] of Object.entries(value as Record<string, unknown>)) {
      out[key] = typeof dep === 'string' ? dep : String(dep);
    }
    return out;
  };

  return {
    name: typeof record.name === 'string' ? record.name : undefined,
    scripts: asRecord(record.scripts),
    dependencies: asRecord(record.dependencies),
    devDependencies: asRecord(record.devDependencies),
    packageManager: typeof record.packageManager === 'string' ? record.packageManager : undefined,
  };
}
