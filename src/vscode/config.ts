import * as vscode from 'vscode';
import type { AnalysisConfig } from '../core/types';

/**
 * Reads user settings under `devloom.analysis` and maps them to core
 * configuration overrides. Unset values fall back to the core defaults.
 */
export function loadAnalysisConfig(): Partial<AnalysisConfig> {
  const config = vscode.workspace.getConfiguration('devloom');
  const overrides: Partial<AnalysisConfig> = {};

  const maxFiles = config.get<number | undefined>('analysis.maxFiles');
  if (typeof maxFiles === 'number' && Number.isFinite(maxFiles) && maxFiles > 0) {
    overrides.maxFiles = Math.floor(maxFiles);
  }

  const excluded = config.get<string[] | undefined>('analysis.excluded');
  if (Array.isArray(excluded)) {
    const names = excluded.filter((name) => typeof name === 'string' && name.trim() !== '');
    if (names.length > 0) overrides.excluded = names;
  }

  const maxReadChars = config.get<number | undefined>('analysis.maxReadChars');
  if (typeof maxReadChars === 'number' && Number.isFinite(maxReadChars) && maxReadChars > 0) {
    overrides.maxReadChars = Math.floor(maxReadChars);
  }

  return overrides;
}
