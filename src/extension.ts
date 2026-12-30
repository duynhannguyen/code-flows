import * as vscode from 'vscode';
import { parseMessage } from './core/messages';
import { listMeta } from './core/model';
import { Controller } from './controller';
import { FlowView, VIEW_ID } from './view';

export async function activate(context: vscode.ExtensionContext) {
  const controller = new Controller(context);
  const command = (name: string, run: (...args: unknown[]) => unknown) =>
    vscode.commands.registerCommand(`codeFlows.${name}`, run);

  context.subscriptions.push(
    controller,
    vscode.window.registerWebviewViewProvider(VIEW_ID, new FlowView(context.extensionUri, controller)),
    command('next', () => controller.walk('next')),
    command('previous', () => controller.walk('previous')),
    command('close', () => controller.close()),
    command('recheck', () => controller.recheck()),
    command('copyInstructions', () => controller.copyInstructions()),
    command('goToStep', async (id) => {
      if (typeof id === 'string') return controller.select(id, false);
      const steps = Object.entries(controller.steps());
      const picked = await vscode.window.showQuickPick(
        steps.map(([step, s]) => ({ label: `${s.number}. ${s.symbol}`, description: `${s.file}:${s.line}`, step })),
        { placeHolder: 'Go to step', matchOnDescription: true },
      );
      if (picked) await controller.select(picked.step, false);
    }),
    command('open', async (path) => {
      if (typeof path === 'string') return controller.open(path);
      const picked = await vscode.window.showQuickPick(
        controller.list().map((f) => ({ label: f.title, description: f.error ?? listMeta(f), id: f.id })),
        { placeHolder: 'Open a flow' },
      );
      if (picked) await controller.open(picked.id);
    }),
  );

  await controller.load(true);

  return {
    /** For the integration tests. */
    snapshot: () => ({
      flows: controller.list(),
      active: controller.current && { ...controller.current, steps: controller.steps() },
      painted: controller.marks.painted,
      view: controller.view(),
    }),
    /** The path a webview message takes. */
    send: async (raw: unknown) => {
      const message = parseMessage(raw);
      if (message) await controller.handle(message);
    },
  };
}

export type Api = Awaited<ReturnType<typeof activate>>;
