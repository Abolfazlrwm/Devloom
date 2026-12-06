/** Metadata of a finding sent to an AI provider. No file contents. */
export interface AiFindingMetadata {
  id: string;
  severity: string;
  category: string;
  title: string;
  detail?: string;
  file?: string;
}

/** High-level workspace stack summary sent to an AI provider. Names only. */
export interface AiWorkspaceSummary {
  languages: string[];
  packageManagers: string[];
  frameworks: string[];
}

export interface AiExplainRequest {
  finding: AiFindingMetadata;
  workspaceSummary: AiWorkspaceSummary;
}

export interface AiProviderCallOptions {
  apiKey: string;
  model: string;
  /** Caller cancellation (e.g. the user dismissing the progress toast). */
  signal?: AbortSignal;
  /** Upper bound for the whole request; defaults to 30 seconds. */
  timeoutMs?: number;
}

/**
 * A BYOK (bring your own key) AI provider.
 *
 * Implementations receive finding METADATA only — never file contents and
 * never environment variable values — and must never log the API key.
 */
export interface AIProvider {
  readonly id: string;
  readonly label: string;
  explainFinding(request: AiExplainRequest, options: AiProviderCallOptions): Promise<string>;
}
