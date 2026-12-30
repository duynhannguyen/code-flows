import { join } from 'node:path';
import * as vscode from 'vscode';
import { findCall } from './core/callSite';
import { hashCode } from './core/hash';
import { relativeTo, samePath } from './core/paths';
import { chooseSymbol, cleanName, findNameLine, symbolParts, type SymbolNode } from './core/symbols';
import type { Step } from './core/types';

export interface Candidate {
  file: string;
  /** 0-based. */
  line: number;
}

export interface Resolved {
  status: 'ok' | 'missing' | 'approximate';
  /** Relative to the repo root. */
  file: string;
  uri: vscode.Uri;
  range?: vscode.Range;
  name?: vscode.Position;
  calls: { to: string; call: string; label?: string; range?: vscode.Range }[];
  hash?: string;
  candidates: Candidate[];
}

interface Node extends SymbolNode {
  range: vscode.Range;
  position: vscode.Position;
  children: Node[];
}

function toNode(symbol: vscode.DocumentSymbol | vscode.SymbolInformation): Node {
  const flat = !('children' in symbol);
  const range = flat ? symbol.location.range : symbol.range;
  const position = flat ? range.start : symbol.selectionRange.start;
  return {
    name: flat && symbol.containerName ? `${symbol.containerName}.${symbol.name}` : symbol.name,
    start: range.start.line,
    // A range that ends at column 0 does not reach into that line.
    end: range.end.character === 0 && range.end.line > range.start.line ? range.end.line - 1 : range.end.line,
    nameLine: position.line,
    range,
    position,
    children: flat ? [] : symbol.children.map(toNode),
  };
}

/** About 10 s in all: a language server can be slow to start. */
const RETRY_MS = [200, 400, 800, 1600, 3200, 3800];
/** Files that gave no symbols after all retries are asked only once from then on. */
const withoutSymbols = new Set<string>();

async function symbolsOf(uri: vscode.Uri, stale: () => boolean): Promise<Node[]> {
  const waits = withoutSymbols.has(uri.toString()) ? [] : RETRY_MS;
  for (let attempt = 0; ; attempt++) {
    const found = await vscode.commands.executeCommand<(vscode.DocumentSymbol | vscode.SymbolInformation)[] | undefined>(
      'vscode.executeDocumentSymbolProvider',
      uri,
    );
    if (found?.length) {
      withoutSymbols.delete(uri.toString());
      return found.map(toNode);
    }
    const wait = waits[attempt];
    if (wait === undefined || stale()) break;
    await new Promise((done) => setTimeout(done, wait));
  }
  if (!stale()) withoutSymbols.add(uri.toString());
  return [];
}

function callsIn(document: vscode.TextDocument, range: vscode.Range | undefined, step: Step): Resolved['calls'] {
  const body = range ? document.getText(range) : '';
  const from = range ? document.offsetAt(range.start) : 0;
  return step.next.flatMap(({ to, call, label }) => {
    if (!call) return [];
    const at = findCall(body, call);
    const found = at && new vscode.Range(document.positionAt(from + at.start), document.positionAt(from + at.end));
    return [{ to, call, label, range: found }];
  });
}

async function inFile(root: string, file: string, step: Step, line: number, stale: () => boolean): Promise<Resolved> {
  const uri = vscode.Uri.file(join(root, file));
  const missing: Resolved = { status: 'missing', file, uri, calls: [], candidates: [] };
  let document: vscode.TextDocument;
  try {
    document = await vscode.workspace.openTextDocument(uri);
  } catch {
    return missing;
  }
  const symbols = await symbolsOf(uri, stale);
  if (symbols.length) {
    const node = chooseSymbol(symbols, step.symbol, line);
    if (!node) return missing;
    const range = document.validateRange(node.range);
    return {
      ...missing,
      status: 'ok',
      range,
      name: node.position,
      calls: callsIn(document, range, step),
      hash: hashCode(document.getText(range)),
    };
  }
  const near = findNameLine(document.getText().split(/\r?\n/), step.symbol, line);
  if (near === undefined) return missing;
  const range = document.lineAt(near).range;
  return { ...missing, status: 'approximate', range, name: range.start, calls: callsIn(document, range, step) };
}

/** Places with the same name in other files of the repo. */
async function search(root: string, step: Step, not: string): Promise<Candidate[]> {
  const parts = symbolParts(step.symbol);
  const wanted = parts.pop()!;
  const found =
    (await vscode.commands.executeCommand<vscode.SymbolInformation[] | undefined>('vscode.executeWorkspaceSymbolProvider', wanted)) ?? [];
  const hits = found.flatMap((symbol) => {
    const file = symbol.location.uri.scheme === 'file' ? relativeTo(root, symbol.location.uri.fsPath) : undefined;
    if (!file || samePath(file, not) || /(^|\/)node_modules\//.test(file) || cleanName(symbol.name).at(-1) !== wanted) return [];
    const qualified = parts.length > 0 && symbol.containerName.includes(parts.at(-1)!);
    return [{ file, line: symbol.location.range.start.line, qualified }];
  });
  const best = hits.some((h) => h.qualified) ? hits.filter((h) => h.qualified) : hits;
  return [...new Map(best.map(({ file, line }) => [`${file}:${line}`, { file, line }])).values()].slice(0, 5);
}

export async function resolveStep(
  root: string,
  step: Step,
  moved: { file: string; line?: number } | undefined,
  stale: () => boolean,
): Promise<Resolved> {
  const here = () => inFile(root, step.file, step, step.line - 1, stale);
  let result = moved ? await inFile(root, moved.file, step, moved.line ?? step.line - 1, stale) : await here();
  if (moved && result.status === 'missing') {
    const original = await here();
    if (original.status !== 'missing') result = original;
  }
  if (result.status === 'missing' && !stale()) result.candidates = await search(root, step, result.file);
  return result;
}
