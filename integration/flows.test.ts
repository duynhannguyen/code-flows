import * as assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as vscode from 'vscode';
import type { Api } from '../src/extension';

const storage = process.env.CODE_FLOWS_STORAGE!;
const flows = join(storage, 'fixture-ws');
let api: Api;

async function until<T>(what: string, read: () => T | undefined | false, ms = 30_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > end) assert.fail(`timed out: ${what}\n${JSON.stringify(api.snapshot(), null, 1)}`);
    await new Promise((done) => setTimeout(done, 50));
  }
}

const active = () => api.snapshot().active;
const step = (id: string) => active()?.steps[id];
const status = (id: string, wanted: string) => until(`step ${id} is ${wanted}`, () => step(id)?.status === wanted && step(id));
const current = (id: string) => until(`current step is ${id}`, () => active()?.position.current === id);
const painted = (file: string) => api.snapshot().painted.find((p) => p.file.endsWith(file));

const uri = (file: string) => vscode.Uri.joinPath(vscode.workspace.workspaceFolders![0]!.uri, 'src', file);
const original = (file: string) => readFileSync(uri(file).fsPath, 'utf8');

/** Edits the open document only; nothing is saved. */
async function setText(file: string, text: string): Promise<void> {
  const document = await vscode.workspace.openTextDocument(uri(file));
  const edit = new vscode.WorkspaceEdit();
  edit.replace(document.uri, document.validateRange(new vscode.Range(0, 0, 1e6, 0)), text);
  assert.ok(await vscode.workspace.applyEdit(edit));
}

const flow = (title: string, steps: object[]) =>
  JSON.stringify({ version: 1, title, createdAt: new Date().toISOString(), steps });

const node = (id: string, symbol: string, file: string, line: number, ...next: [string, string?][]) => ({
  id,
  symbol,
  file: `src/${file}`,
  line,
  note: `note ${id}`,
  next: next.map(([to, call]) => ({ to, call, label: 'calls' })),
});

const main = flow('Save draft', [
  node('1', 'save', 'Story.tsx', 7, ['2', 'saveDraft(area, text)'], ['4', "track('save')"]),
  node('2', 'saveDraft', 'api.ts', 5, ['3', 'service.write(area, text)']),
  node('3', 'DraftService.write', 'service.ts', 2),
  node('4', 'track', 'track.ts', 1),
]);

describe('Code Flows', () => {
  before(async () => {
    api = await vscode.extensions.getExtension<Api>('duynhannguyen.code-flows')!.activate();
    await mkdir(flows, { recursive: true });
    await vscode.commands.executeCommand('codeFlows.view.focus');
  });

  it('opens a new flow file and resolves .ts and .tsx functions', async () => {
    await writeFile(join(flows, '2026-12-30-save.json'), main);
    await until('the flow opens', () => active()?.flow.title === 'Save draft');
    assert.strictEqual(active()!.position.current, '1');
    for (const id of ['1', '2', '3', '4']) await status(id, 'ok');
    assert.strictEqual(step('1')!.line, 7);
    assert.strictEqual(step('3')!.line, 2);
    assert.deepStrictEqual(step('1')!.lostCalls, []);

    const story = await until('marks in Story.tsx', () => painted('Story.tsx'));
    assert.deepStrictEqual(story.current, [[7, 14]]);
    assert.deepStrictEqual(story.calls.map((c) => c.line), [8, 12]);
    assert.ok(story.calls[0]!.text.startsWith('saveDraft(') && story.calls[0]!.text.includes('\n'));
    assert.deepStrictEqual(story.after, ['→ step 2: saveDraft', '→ step 4: track']);
    await until('the cursor is on the call', () => vscode.window.activeTextEditor?.selection.active.line === 7);
  });

  it('walks next through every step, and previous back', async () => {
    await vscode.commands.executeCommand('codeFlows.next');
    await current('2');
    await until('api.ts is open', () => vscode.window.activeTextEditor?.document.fileName.endsWith('api.ts'));
    await vscode.commands.executeCommand('codeFlows.next');
    await current('3');
    await vscode.commands.executeCommand('codeFlows.next');
    await current('4');
    await vscode.commands.executeCommand('codeFlows.previous');
    await current('3');
    await vscode.commands.executeCommand('codeFlows.previous');
    await current('2');
    await vscode.commands.executeCommand('codeFlows.previous');
    await current('1');
  });

  it('keeps a function that moved 100 lines down ok', async () => {
    const text = original('service.ts');
    await setText('service.ts', `${'// filler\n'.repeat(100)}${text}`);
    await until('the new line', () => step('3')?.line === 102);
    assert.strictEqual(step('3')!.status, 'ok');
    await setText('service.ts', text);
    await until('the old line', () => step('3')?.line === 2);
  });

  it('marks an edited body changed until it is accepted', async () => {
    const text = original('track.ts');
    await setText('track.ts', text.replace('console.log(event)', 'console.warn(event)'));
    await status('4', 'changed');
    await api.send({ type: 'recheck', step: '4' });
    await status('4', 'ok');
    await setText('track.ts', text);
    await status('4', 'changed');
    await api.send({ type: 'recheck', step: '4' });
    await status('4', 'ok');
  });

  it('marks a removed function missing', async () => {
    const text = original('track.ts');
    await setText('track.ts', 'export const nothing = 1;\n');
    await status('4', 'missing');
    await setText('track.ts', text);
    await status('4', 'ok');
  });

  it('offers a function that moved to another file, and takes it only when asked', async () => {
    const service = original('service.ts');
    const other = original('other.ts');
    await setText('other.ts', `${other}\n${service}`);
    await setText('service.ts', 'export const gone = 1;\n');
    const missing = await until('a candidate', () => (step('3')?.candidates.length ? step('3') : undefined));
    assert.strictEqual(missing.status, 'missing');
    assert.strictEqual(missing.file, 'src/service.ts');
    assert.strictEqual(missing.candidates[0]!.file, 'src/other.ts');
    await api.send({ type: 'accept', step: '3', index: 0 });
    await status('3', 'ok');
    assert.strictEqual(step('3')!.file, 'src/other.ts');
    await setText('service.ts', service);
    await setText('other.ts', other);
    // The accepted place is gone again: the file of the flow is used.
    await until('back in service.ts', () => step('3')?.file === 'src/service.ts' && step('3')!.status === 'ok');
  });

  it('keeps working next to a broken flow file, and lists it with its error', async () => {
    await writeFile(join(flows, '2026-12-30-broken.json'), '{"version": 1,');
    const broken = await until('the error row', () => api.snapshot().flows.find((f) => f.error));
    assert.match(broken.error!, /not valid JSON/);
    assert.ok(api.snapshot().flows.some((f) => f.title === 'Save draft' && !f.error));
    assert.strictEqual(active()!.flow.title, 'Save draft');
  });

  it('marks only the line in a file without symbols', async () => {
    await writeFile(join(flows, '2026-12-30-job.json'), flow('Job', [node('1', 'runJob', 'jobs.unknown', 1)]));
    await until('the job flow opens', () => active()?.flow.title === 'Job');
    await status('1', 'approximate');
    assert.strictEqual(step('1')!.line, 2);
  });

  it('walks from one part of a flow to the next, and marks only the open part', async () => {
    const parts = [
      { title: 'Send', steps: [node('1', 'save', 'Story.tsx', 7, ['2', 'saveDraft(area, text)']), node('2', 'saveDraft', 'api.ts', 5)] },
      { title: 'Write', summary: 'On the server', steps: [node('1', 'DraftService.write', 'service.ts', 2)] },
    ];
    await writeFile(join(flows, '2026-12-30-parts.json'), JSON.stringify({ version: 1, title: 'In parts', createdAt: new Date().toISOString(), parts }));
    await until('the flow opens', () => active()?.flow.title === 'In parts');
    await current('1.1');
    assert.strictEqual(api.snapshot().flows.find((f) => f.title === 'In parts')!.parts, 2);
    await until('marks in Story.tsx', () => painted('Story.tsx'));

    await vscode.commands.executeCommand('codeFlows.next');
    await vscode.commands.executeCommand('codeFlows.next');
    await current('2.1');
    await status('2.1', 'ok');
    assert.strictEqual(step('2.1')!.number, 1);
    assert.strictEqual(step('1.1'), undefined);
    await until('service.ts is open and marked', () => vscode.window.activeTextEditor?.document.fileName.endsWith('service.ts') && painted('service.ts'));
    assert.strictEqual(painted('Story.tsx'), undefined);
    const view = api.snapshot().view;
    assert.ok(view.kind === 'flow');
    assert.strictEqual(view.part, 1);
    assert.deepStrictEqual(view.parts, [
      { title: 'Send', summary: undefined, first: '1.1', steps: 2 },
      { title: 'Write', summary: 'On the server', first: '2.1', steps: 1 },
    ]);

    // The button of a part sends its first step.
    await api.send({ type: 'select', step: view.parts[0]!.first });
    await current('1.1');
    await vscode.commands.executeCommand('codeFlows.close');
  });

  it('takes the baseline of every part when the flow opens', async () => {
    const saved = () => JSON.parse(readFileSync(join(flows, '.state.json'), 'utf8')).flows['2026-12-30-parts.json'];
    assert.ok(saved().steps['2.1'].hash);
    const parts = [
      { title: 'One', steps: [node('1', 'saveDraft', 'api.ts', 5)] },
      { title: 'Two', steps: [node('1', 'track', 'track.ts', 1)] },
    ];
    await writeFile(join(flows, '2026-12-30-unread.json'), JSON.stringify({ version: 1, title: 'Unread', createdAt: new Date().toISOString(), parts }));
    await until('the flow opens', () => active()?.flow.title === 'Unread');
    await until('a baseline of the part not visited', () => {
      const state = JSON.parse(readFileSync(join(flows, '.state.json'), 'utf8'));
      return state.flows['2026-12-30-unread.json']?.steps?.['2.1']?.hash;
    });
    assert.strictEqual(active()!.position.current, '1.1');
  });

  it('clears the active flow and its marks on close', async () => {
    await vscode.commands.executeCommand('codeFlows.open', join(flows, '2026-12-30-save.json'));
    await until('marks', () => api.snapshot().painted.length);
    await vscode.commands.executeCommand('codeFlows.close');
    assert.strictEqual(active(), undefined);
    assert.deepStrictEqual(api.snapshot().painted, []);
    assert.strictEqual(api.snapshot().view.kind, 'list');
  });

  it('writes its state and leaves the flow files as they were', async () => {
    const state = JSON.parse(readFileSync(join(flows, '.state.json'), 'utf8'));
    assert.ok(state.flows['2026-12-30-save.json'].steps['1'].hash);
    assert.strictEqual(readFileSync(join(flows, '2026-12-30-save.json'), 'utf8'), main);
    assert.ok(!(await readdir(flows)).some((name) => name.endsWith('.tmp')));
  });
});
