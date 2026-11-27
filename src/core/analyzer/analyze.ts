import { detectFrameworks } from './detectFrameworks';
import { detectLanguages } from './detectLanguages';
import { detectPackageManagers } from './detectPackageManagers';
import { collectScripts } from './collectScripts';
import { walkFiles } from '../fs/walk';
import { runDoctor, collectFindings } from '../doctor/engine';
import { ALL_CHECKS } from '../doctor/checks';
import {
  DEFAULT_ANALYSIS_CONFIG,
  type AnalysisConfig,
  type AnalysisResult,
  type Check,
  type Detections,
  type FileReader,
  type ProjectContext,
} from '../types';

export interface AnalyzeOptions {
  /** Absolute path of the workspace root in host format. */
  root: string;
  workspaceName: string;
  trusted: boolean;
  fs: FileReader;
  config?: Partial<AnalysisConfig>;
  signal?: AbortSignal;
  onProgress?: (message: string, increment?: number) => void;
  /** Checks to run; defaults to the full registry. Used by tests. */
  checks?: readonly Check[];
}

/**
 * Orchestrates a full read-only workspace analysis: walk the tree, detect
 * languages, package managers and frameworks, then run every doctor check.
 * Nothing is ever written or executed.
 */
export async function analyzeWorkspace(options: AnalyzeOptions): Promise<AnalysisResult> {
  const startedAt = new Date().toISOString();
  const config: AnalysisConfig = { ...DEFAULT_ANALYSIS_CONFIG, ...options.config };
  const { fs, signal } = options;
  const progress = options.onProgress ?? (() => undefined);

  progress('Collecting workspace files', 0);
  const { files, truncated } = await walkFiles(fs, {
    excluded: config.excluded,
    maxFiles: config.maxFiles,
    signal,
  });

  progress('Detecting languages and package managers', 30);
  const languages = detectLanguages(files);
  const packageManagers = await detectPackageManagers(files, fs, config.maxReadChars);

  progress('Detecting frameworks and scripts', 60);
  const frameworks = await detectFrameworks(files, fs, config.maxReadChars);
  const scripts = await collectScripts(files, fs, config.maxReadChars);

  const detections: Detections = {
    languages,
    packageManagers,
    frameworks,
    scripts,
    additionalEcosystems: languages.filter((l) => !l.supported).map((l) => l.name),
  };

  const context: ProjectContext = {
    root: options.root,
    workspaceName: options.workspaceName,
    files,
    truncated,
    config,
    detections,
    trusted: options.trusted,
  };

  progress('Running doctor checks', 80);
  const checkResults = await runDoctor(context, fs, options.checks ?? ALL_CHECKS, {
    signal,
    onProgress: (message) => progress(message),
  });
  const findings = collectFindings(checkResults);

  progress('Analysis complete', 100);

  return {
    context,
    startedAt,
    finishedAt: new Date().toISOString(),
    findings,
    checkResults,
  };
}
