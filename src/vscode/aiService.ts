import * as vscode from 'vscode';
import { openAiProvider } from '../core/ai/openaiProvider';
import type { AiExplainRequest, AiFindingMetadata } from '../core/ai/types';
import type { Finding, ProjectContext } from '../core/types';

const SECRET_KEY = 'devloom.ai.openai.apiKey';
const CONSENT_KEY = 'devloom.ai.consentAlways';

/**
 * BYOK AI assistant glue: stores the API key in VS Code SecretStorage,
 * requires explicit consent before the first request, stays disabled by
 * default, and refuses to run in untrusted workspaces.
 */
export class AiService {
  constructor(
    private readonly secrets: vscode.SecretStorage,
    private readonly globalState: vscode.Memento,
  ) {}

  async getApiKey(): Promise<string | undefined> {
    return this.secrets.get(SECRET_KEY);
  }

  async setApiKey(key: string): Promise<void> {
    await this.secrets.store(SECRET_KEY, key);
  }

  async deleteApiKey(): Promise<void> {
    await this.secrets.delete(SECRET_KEY);
  }

  private isEnabled(): boolean {
    return vscode.workspace.getConfiguration('devloom').get<boolean>('ai.enabled', false);
  }

  private getModel(): string {
    return vscode.workspace.getConfiguration('devloom').get<string>('ai.model', 'gpt-4o-mini');
  }

  private async askConsent(): Promise<boolean> {
    if (this.globalState.get<boolean>(CONSENT_KEY) === true) return true;
    const choice = await vscode.window.showQuickPick(
      [
        {
          label: 'Allow once',
          description: 'Send only this finding metadata for this request.',
        },
        {
          label: 'Always allow',
          description: 'Remember the consent for this machine.',
        },
        { label: 'Cancel', description: 'Do not send anything.' },
      ],
      {
        title:
          'Devloom AI: allow sending finding metadata (no file contents, no environment values) to OpenAI?',
        ignoreFocusOut: true,
      },
    );
    if (choice === undefined || choice.label === 'Cancel') return false;
    if (choice.label === 'Always allow') {
      await this.globalState.update(CONSENT_KEY, true);
    }
    return true;
  }

  /** Explains a finding with AI after consent; returns the explanation text. */
  async explainFinding(finding: Finding, context: ProjectContext): Promise<string | undefined> {
    if (!vscode.workspace.isTrusted) {
      void vscode.window.showWarningMessage('Devloom AI: requires a trusted workspace.');
      return undefined;
    }
    if (!this.isEnabled()) {
      void vscode.window.showWarningMessage(
        'Devloom AI is disabled. Set devloom.ai.enabled to true and run Devloom: Configure AI Assistant.',
      );
      return undefined;
    }
    const apiKey = await this.getApiKey();
    if (apiKey === undefined || apiKey === '') {
      void vscode.window.showWarningMessage(
        'Devloom AI: no API key stored. Run Devloom: Configure AI Assistant first.',
      );
      return undefined;
    }
    if (!(await this.askConsent())) return undefined;

    const metadata: AiFindingMetadata = {
      id: finding.id,
      severity: finding.severity,
      category: finding.category,
      title: finding.title,
      ...(finding.detail === undefined ? {} : { detail: finding.detail }),
      ...(finding.file === undefined ? {} : { file: finding.file }),
    };
    const request: AiExplainRequest = {
      finding: metadata,
      workspaceSummary: {
        languages: context.detections.languages.map((l) => l.name),
        packageManagers: context.detections.packageManagers.map((p) => p.name),
        frameworks: context.detections.frameworks.map((f) => f.name),
      },
    };

    try {
      return await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: 'Devloom AI: explaining finding',
          cancellable: true,
        },
        async (_progress, token) => {
          const controller = new AbortController();
          const subscription = token.onCancellationRequested(() => controller.abort());
          try {
            return await openAiProvider.explainFinding(request, {
              apiKey,
              model: this.getModel(),
              signal: controller.signal,
            });
          } finally {
            subscription.dispose();
          }
        },
      );
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        void vscode.window.showInformationMessage('Devloom AI: request cancelled.');
        return undefined;
      }
      const message = error instanceof Error ? error.message : String(error);
      void vscode.window.showErrorMessage(`Devloom AI: request failed. ${message}`);
      return undefined;
    }
  }
}
