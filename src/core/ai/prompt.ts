import type { AiExplainRequest } from './types';

const SYSTEM_PROMPT = [
  'You are DEVLOOM, a workspace doctor assistant for software developers.',
  'You receive metadata about one workspace health finding.',
  'Explain concisely what the problem means, why it matters, and how to fix it.',
  'Never ask for secrets, API keys or environment variable values.',
  'Answer in at most three short paragraphs.',
].join(' ');

export function buildSystemPrompt(): string {
  return SYSTEM_PROMPT;
}

/** Builds the user prompt from finding metadata only. */
export function buildExplainPrompt(request: AiExplainRequest): string {
  const { finding, workspaceSummary } = request;
  const lines = [
    'Explain this workspace health finding:',
    `Check id: ${finding.id}`,
    `Severity: ${finding.severity}`,
    `Category: ${finding.category}`,
    `Title: ${finding.title}`,
  ];
  if (finding.detail !== undefined) lines.push(`Detail: ${finding.detail}`);
  if (finding.file !== undefined) lines.push(`File: ${finding.file}`);
  lines.push(
    `Workspace stack: languages [${workspaceSummary.languages.join(', ')}], package managers [${workspaceSummary.packageManagers.join(', ')}], frameworks [${workspaceSummary.frameworks.join(', ')}]`,
  );
  return lines.join('\n');
}
