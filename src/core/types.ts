/**
 * DEVLOOM core domain types.
 *
 * Everything in `src/core` is framework-free: no `vscode` imports, no direct
 * filesystem access (see the `FileReader` abstraction below), no shell
 * execution. This keeps the whole analysis engine unit-testable in plain
 * Node.js and portable across platforms.
 */

/**
 * Minimal filesystem abstraction used by every core module.
 *
 * All paths are workspace-relative and use forward slashes, including on
 * Windows (e.g. `src/app/settings.py`). The empty string refers to the
 * workspace root.
 *
 * Semantics:
 * - `exists` resolves `true` for both files and directories, `false` when missing.
 * - `read` resolves the UTF-8 text of a file, or `undefined` when the path is
 *   missing, is a directory, or cannot be read. It never rejects.
 * - `list` resolves the entry names of a directory and **rejects** when the
 *   path is not a directory (or cannot be read), mirroring `ENOTDIR`.
 * - `listEntries` (optional) is `list` with the type of each entry. Readers
 *   that can provide it cheaply should: the walker then needs one call per
 *   directory instead of one per entry, and can refuse to descend into
 *   symbolic links to directories (link loops, trees outside the workspace).
 */
export interface FileReader {
  exists(path: string): Promise<boolean>;
  read(path: string): Promise<string | undefined>;
  list(path: string): Promise<string[]>;
  listEntries?(path: string): Promise<DirectoryEntry[]>;
}

/** One typed entry of a directory listing (see `FileReader.listEntries`). */
export interface DirectoryEntry {
  name: string;
  /** Type of the entry itself, or of the link target for symbolic links. */
  type: 'file' | 'directory' | 'other';
  /** True when the entry is a symbolic link (or a Windows junction). */
  symlink: boolean;
}

/** Severity of a finding, ordered from most to least critical. */
export type Severity = 'error' | 'warning' | 'info' | 'hint';

export const SEVERITY_ORDER: Record<Severity, number> = {
  error: 0,
  warning: 1,
  info: 2,
  hint: 3,
};

/** Area of the workspace a finding belongs to. */
export type FindingCategory =
  'dependencies' | 'environment' | 'framework' | 'security' | 'vcs' | 'tooling';

/**
 * A file-level before/after preview for a fix.
 *
 * Still strictly copy-only: the preview describes what the file *would*
 * look like. DEVLOOM never writes it to disk — the user reads the diff and
 * copies whatever they decide to keep.
 */
export interface FixPreview {
  /** Workspace-relative path (forward slashes) the preview applies to. */
  file: string;
  /** Content as it existed at analysis time; `''` for a missing file. */
  before: string;
  /** The suggested content DEVLOOM would put in the file. */
  after: string;
  /** Optional editor language id (e.g. `ignore`, `ini`) for highlighting. */
  language?: string;
}

/** A suggested fix. DEVLOOM is read-only: fixes are copyable text only. */
export interface Fix {
  /** Short human description of the fix. */
  description: string;
  /**
   * Copyable text (shell command, config snippet, ...) the user can apply
   * manually. DEVLOOM never applies fixes itself.
   */
  text?: string;
  /**
   * Optional file-level before/after preview rendered as a diff. Copy-only:
   * DEVLOOM shows it, never applies it.
   */
  preview?: FixPreview;
}

/** A single diagnostic produced by a check. */
export interface Finding {
  /** Stable dotted identifier, e.g. `deps.node-modules-missing`. */
  id: string;
  severity: Severity;
  category: FindingCategory;
  /** One-line summary shown in the sidebar. */
  title: string;
  /** Optional longer explanation. */
  detail?: string;
  /** Workspace-relative path with forward slashes, when applicable. */
  file?: string;
  /** 1-based line number inside `file`, when known. */
  line?: number;
  /** Suggested fix as copyable text. */
  fix?: Fix;
  /**
   * Name of the workspace folder this finding belongs to, set only in
   * merged multi-root results (single-folder analyses leave it unset).
   * The `file` path stays relative to that folder.
   */
  folder?: string;
}

/** A language or ecosystem detected in the workspace. */
export interface LanguageDetection {
  id: string;
  name: string;
  /** Files that prove the detection (workspace-relative). */
  evidence: string[];
  /** Whether DEVLOOM actively analyzes this language in 0.1.0. */
  supported: boolean;
}

/** A package manager detected in the workspace. */
export interface PackageManagerDetection {
  id: string;
  name: string;
  ecosystem: 'node' | 'python';
  /** Lockfile path, when one exists. */
  lockfile?: string;
  evidence: string[];
}

/** A framework detected in the workspace. */
export interface FrameworkDetection {
  id: string;
  name: string;
  evidence: string[];
}

/** Everything the analyzer detected before checks run. */
export interface Detections {
  languages: LanguageDetection[];
  packageManagers: PackageManagerDetection[];
  frameworks: FrameworkDetection[];
  /** Scripts from package.json, when present. */
  scripts: Record<string, string>;
  /** Ecosystems spotted but not analyzed in 0.1.0 (reported only). */
  additionalEcosystems: string[];
}

/** Configuration for a single analysis run. */
export interface AnalysisConfig {
  /** Maximum number of files the walker will collect. */
  maxFiles: number;
  /** Directory names skipped while walking. */
  excluded: string[];
  /** Maximum text length read from a single file; larger files are skipped. */
  maxReadChars: number;
}

export const DEFAULT_ANALYSIS_CONFIG: AnalysisConfig = {
  maxFiles: 5000,
  excluded: [
    'node_modules',
    '.git',
    'venv',
    '.venv',
    'dist',
    'build',
    'out',
    'coverage',
    '__pycache__',
    '.tox',
    '.mypy_cache',
    '.pytest_cache',
    '.next',
    '.cache',
    'target',
    '.idea',
    '.vscode-test',
  ],
  maxReadChars: 200_000,
};

/** Immutable snapshot of the workspace handed to every check. */
export interface ProjectContext {
  /** Absolute path of the analyzed workspace root in host format. */
  root: string;
  workspaceName: string;
  /** Workspace-relative file paths with forward slashes. */
  files: string[];
  /** True when the walk hit `maxFiles` and stopped early. */
  truncated: boolean;
  config: AnalysisConfig;
  detections: Detections;
  /**
   * Whether the workspace is trusted. In untrusted workspaces DEVLOOM keeps
   * the analysis strictly read-only and skips checks that would inspect
   * environment file contents.
   */
  trusted: boolean;
}

/**
 * A single doctor check. Checks are pure with respect to the VS Code API:
 * they receive the project context and a `FileReader` and return findings.
 */
export interface Check {
  id: string;
  run(ctx: ProjectContext, fs: FileReader, signal?: AbortSignal): Promise<Finding[]>;
}

/** Outcome of one check inside an analysis run. */
export interface CheckResult {
  checkId: string;
  findings: Finding[];
  durationMs: number;
  /** Error message when the check itself failed (vs. produced findings). */
  error?: string;
  /** Owning workspace folder name, set only in merged multi-root results. */
  folder?: string;
}

/**
 * Health verdict of one workspace folder inside a multi-root analysis.
 * The health shape mirrors `computeHealthScore` without importing it here
 * (types.ts stays dependency-free).
 */
export interface FolderSummary {
  /** Workspace folder display name. */
  name: string;
  /** Absolute host path of the folder root. */
  root: string;
  trusted: boolean;
  /** Files collected inside this folder. */
  filesScanned: number;
  /** True when this folder's walk hit `maxFiles`. */
  truncated: boolean;
  /** Findings produced inside this folder. */
  findings: number;
  /** Checks that failed (crashed) inside this folder. */
  failedChecks: number;
  health: { score: number; grade: string; label: string };
}

/** Complete result of an analysis run. */
export interface AnalysisResult {
  context: ProjectContext;
  /** ISO 8601 timestamp when the run started. */
  startedAt: string;
  /** ISO 8601 timestamp when the run finished. */
  finishedAt: string;
  findings: Finding[];
  checkResults: CheckResult[];
  /** How `.devloomrc.json` shaped this run; absent without a valid file. */
  rc?: RcSummary;
  /**
   * Per-folder verdicts, present only when the analysis covered several
   * workspace roots at once (multi-root merge). Single-folder results —
   * including the headless CLI — never set this field.
   */
  folders?: FolderSummary[];
}

/** Summary of the workspace configuration applied to an analysis run. */
export interface RcSummary {
  /** Number of recognized rule entries. */
  rules: number;
  /** Number of ignore patterns. */
  ignore: number;
  /** Findings whose severity was overridden by a rule. */
  overridden: number;
  /** Findings suppressed by a rule or an ignore pattern. */
  suppressed: number;
}
