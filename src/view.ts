import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import { parseMessage } from './core/messages';
import type { Controller } from './controller';

export const VIEW_ID = 'codeFlows.view';

export class FlowView implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView;

  constructor(
    private readonly extension: vscode.Uri,
    private readonly controller: Controller,
  ) {
    controller.onDidChange(() => this.post());
    controller.showView = async () => {
      if (this.view) this.view.show(true);
      else await vscode.commands.executeCommand(`${VIEW_ID}.focus`);
    };
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    const roots = ['dist', 'media'].map((dir) => vscode.Uri.joinPath(this.extension, dir));
    view.webview.options = { enableScripts: true, localResourceRoots: roots };
    view.webview.onDidReceiveMessage((raw) => {
      const message = parseMessage(raw);
      if (message) void this.controller.handle(message);
    });
    view.onDidDispose(() => (this.view = undefined));
    view.webview.html = this.html(view.webview);
  }

  private html(webview: vscode.Webview): string {
    const nonce = randomBytes(16).toString('base64');
    const uri = (...path: string[]) => webview.asWebviewUri(vscode.Uri.joinPath(this.extension, ...path));
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${uri('media', 'view.css')}">
<title>Code Flows</title>
</head>
<body>
<main id="app"></main>
<script nonce="${nonce}" src="${uri('dist', 'webview.js')}"></script>
</body>
</html>`;
  }

  private post(): void {
    void this.view?.webview.postMessage(this.controller.view());
  }
}
