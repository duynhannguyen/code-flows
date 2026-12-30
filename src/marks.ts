import * as vscode from 'vscode';
import { stepOrder } from './core/layout';
import { samePath } from './core/paths';
import type { Step } from './core/types';
import type { Resolved } from './resolve';

export interface Marked {
  /** The steps of the open part. Results of other steps are not painted. */
  steps: Step[];
  current: string;
  results: Map<string, Resolved>;
}

/** What is painted in one editor; also what the integration tests look at. */
export interface Painted {
  file: string;
  functions: [number, number][];
  current: [number, number][];
  calls: { line: number; text: string }[];
  after: string[];
}

const color = (id: string) => new vscode.ThemeColor(`codeFlows.${id}`);

export class Marks implements vscode.Disposable {
  painted: Painted[] = [];
  private readonly types: Record<'functions' | 'current' | 'call' | 'gutter' | 'after', vscode.TextEditorDecorationType>;

  constructor(extension: vscode.Uri) {
    const create = vscode.window.createTextEditorDecorationType;
    const block = (background: string, ruler: string) =>
      create({
        isWholeLine: true,
        backgroundColor: color(background),
        overviewRulerColor: color(ruler),
        overviewRulerLane: vscode.OverviewRulerLane.Center,
      });
    const icon = (theme: string) => ({ gutterIconPath: vscode.Uri.joinPath(extension, 'media', `arrow-${theme}.svg`) });
    this.types = {
      functions: block('functionBackground', 'ruler'),
      current: block('currentBackground', 'currentRuler'),
      call: create({ backgroundColor: color('callBackground'), border: '1px solid', borderColor: color('callBorder'), borderRadius: '2px' }),
      gutter: create({ gutterIconSize: 'contain', light: icon('light'), dark: icon('dark') }),
      after: create({ after: { margin: '0 0 0 2em', fontStyle: 'italic', color: color('callText') } }),
    };
  }

  apply(marked: Marked | undefined): void {
    this.painted = vscode.window.visibleTextEditors.flatMap((editor) => this.paint(editor, marked) ?? []);
  }

  private paint(editor: vscode.TextEditor, marked: Marked | undefined): Painted | undefined {
    const functions: vscode.Range[] = [];
    const current: vscode.Range[] = [];
    const calls: vscode.DecorationOptions[] = [];
    const gutter: vscode.Range[] = [];
    const after = new Map<number, string[]>();
    const { document } = editor;
    const order = marked ? stepOrder(marked.steps) : [];
    const targets = new Map(marked?.steps.map((s) => [s.id, { step: s, number: order.indexOf(s.id) + 1 }]));

    for (const [id, result] of marked?.results ?? []) {
      if (!targets.has(id) || !result.range || !samePath(result.uri.fsPath, document.uri.fsPath)) continue;
      const range = document.validateRange(result.range);
      (id === marked!.current ? current : functions).push(range);
      for (const call of result.calls) {
        const target = targets.get(call.to);
        if (!call.range || !target) continue;
        const site = document.validateRange(call.range);
        calls.push({ range: site, hoverMessage: hover(call.label, target.step.note, target.number, call.to) });
        gutter.push(new vscode.Range(site.start, site.start));
        const texts = after.get(site.end.line) ?? [];
        texts.push(`→ step ${target.number}: ${target.step.symbol}`);
        after.set(site.end.line, texts);
      }
    }

    const notes = [...after].map(([line, texts]) => ({
      range: new vscode.Range(document.lineAt(line).range.end, document.lineAt(line).range.end),
      renderOptions: { after: { contentText: texts.join('   ') } },
    }));
    editor.setDecorations(this.types.functions, functions);
    editor.setDecorations(this.types.current, current);
    editor.setDecorations(this.types.call, calls);
    editor.setDecorations(this.types.gutter, gutter);
    editor.setDecorations(this.types.after, notes);

    if (!functions.length && !current.length) return undefined;
    const lines = (r: vscode.Range): [number, number] => [r.start.line + 1, r.end.line + 1];
    return {
      file: document.uri.fsPath,
      functions: functions.map(lines),
      current: current.map(lines),
      calls: calls.map((c) => ({ line: c.range.start.line + 1, text: document.getText(c.range) })),
      after: notes.map((n) => n.renderOptions.after.contentText),
    };
  }

  dispose(): void {
    for (const type of Object.values(this.types)) type.dispose();
  }
}

/** Label and note are written by an AI: `appendText` keeps them from becoming markdown or links. */
function hover(label: string | undefined, note: string, number: number, id: string): vscode.MarkdownString {
  const text = new vscode.MarkdownString();
  text.isTrusted = { enabledCommands: ['codeFlows.goToStep'] };
  if (label) text.appendText(label).appendMarkdown('\n\n');
  text.appendText(note).appendMarkdown('\n\n');
  text.appendMarkdown(`[Go to step ${number}](command:codeFlows.goToStep?${encodeURIComponent(JSON.stringify([id]))})`);
  return text;
}
