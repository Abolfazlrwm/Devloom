import * as vscode from 'vscode';
import { COMMAND_SPECS, type CommandId } from '../core/commands';

type HandlerFactory = (
  context: vscode.ExtensionContext,
) => (...args: never[]) => unknown | Promise<unknown>;

/**
 * Handlers for every command declared in `COMMAND_SPECS`. The `Record`
 * key type makes adding a spec without a handler a compile-time error.
 */
const handlers: Record<CommandId, HandlerFactory> = {
  'devloom.projectOverview': () => () => {
    const folder = vscode.workspace.workspaceFolders?.[0];
    const workspaceName = folder ? folder.name : 'no folder opened';
    void vscode.window.showInformationMessage(
      `DEVLOOM is ready. Workspace: ${workspaceName}. Full analysis arrives in 0.1.0.`,
    );
  },
};

/** Registers every DEVLOOM command with VS Code. */
export function registerCommands(context: vscode.ExtensionContext): void {
  for (const spec of COMMAND_SPECS) {
    const handler = handlers[spec.id](context);
    context.subscriptions.push(vscode.commands.registerCommand(spec.id, handler));
  }
}
