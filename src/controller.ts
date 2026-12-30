import { watch, type FSWatcher } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import * as vscode from 'vscode';
import { loadFlows, type FlowFile } from './core/flows';
import { layout, stepOrder } from './core/layout';
import type { Message } from './core/messages';
import type { StepView, ViewModel } from './core/model';
import { baseName, relativeTo, samePath } from './core/paths';
import { expired } from './core/retention';
import { readState, updateState, type FlowState, type State, type StepBaseline } from './core/state';
import type { Flow, Step, StepStatus } from './core/types';
import { goTo, next, partOf, previous, type Position } from './core/walk';
import { Marks } from './marks';
import { findRepos, storageRoot, type Repo } from './repo';
import { resolveStep, type Resolved } from './resolve';

type Entry = FlowFile & { repo: Repo };

interface Active {
  entry: Entry;
  flow: Flow;
  position: Position;
  state: FlowState;
  results: Map<string, Resolved>;
  /** Newest resolve run of each step; an older one is dropped. */
  runs: Map<string, Promise<Resolved | undefined>>;
}

const now = () => new Date().toISOString();
const allSteps = (flow: Flow): Step[] => flow.parts.flatMap((p) => p.steps);
const openPart = (active: Active): number => partOf(active.flow, active.position.current);
/** The steps on screen: those of the open part. */
const openSteps = (active: Active): Step[] => active.flow.parts[openPart(active)]!.steps;
const baselineKey = (step: Step) => `${step.file}#${step.symbol}`;

export class Controller implements vscode.Disposable {
  private repos: Repo[] = [];
  private entries: Entry[] = [];
  private states = new Map<string, State>();
  private active?: Active;
  private showList = false;
  /** Flow files that do not open on their own any more. */
  private known = new Set<string>();
  private pending?: string;
  private watcher?: FSWatcher;
  private queue: Promise<unknown> = Promise.resolve();
  private refreshTimer?: NodeJS.Timeout;
  private scanTimer?: NodeJS.Timeout;
  private reveals = 0;
  private readonly subscriptions: vscode.Disposable[] = [];
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;
  readonly marks: Marks;
  /** Set by the view: brings the sidebar up. */
  showView: () => Thenable<unknown> = async () => undefined;

  constructor(private readonly context: vscode.ExtensionContext) {
    this.marks = new Marks(context.extensionUri);
    this.subscriptions.push(
      this.marks,
      this.changed,
      vscode.workspace.onDidChangeTextDocument((e) => this.edited(e.document)),
      vscode.window.onDidChangeVisibleTextEditors(() => {
        this.paint();
        if (this.active) this.scheduleRefresh();
      }),
      vscode.workspace.onDidChangeWorkspaceFolders(() => void this.load(false)),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('codeFlows.storagePath')) void this.load(false);
      }),
      vscode.window.onDidChangeWindowState((e) => {
        if (e.focused) void this.enqueue(() => this.openPending());
      }),
    );
    void this.setContext(false);
  }

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const result = this.queue.then(job, job);
    this.queue = result.catch((error) => console.error('Code Flows:', error));
    return result;
  }

  /** Reads all flows. What is there now never opens on its own. */
  load(cleanUp: boolean): Promise<void> {
    return this.enqueue(async () => {
      this.repos = await findRepos(vscode.workspace.workspaceFolders ?? []);
      await this.watch();
      await this.read();
      if (cleanUp) await this.removeExpired();
      for (const entry of this.entries) this.known.add(entry.path);
      await this.recordSeen();
      this.syncActive();
      this.changed.fire();
    });
  }

  private async watch(): Promise<void> {
    this.watcher?.close();
    this.watcher = undefined;
    const root = storageRoot();
    try {
      await mkdir(root, { recursive: true });
      this.watcher = watch(root, { recursive: true }, (_event, name) => {
        if (name && (!name.endsWith('.json') || baseName(name).startsWith('.'))) return;
        clearTimeout(this.scanTimer);
        this.scanTimer = setTimeout(() => void this.scan(), 300);
      });
      this.watcher.on('error', (error) => console.error('Code Flows:', error));
    } catch (error) {
      void vscode.window.showWarningMessage(`Code Flows cannot watch ${root}: ${(error as Error).message}`);
    }
  }

  private async read(): Promise<void> {
    const entries: Entry[] = [];
    const states = new Map<string, State>();
    for (const repo of this.repos) {
      if (!states.has(repo.dir)) states.set(repo.dir, await readState(repo.dir));
      // Two worktrees of a repo share their files, and so may two repos with one name: the first folder wins.
      for (const file of await loadFlows(repo.dir, repo.commonDir)) {
        if (!entries.some((e) => e.path === file.path)) entries.push({ ...file, repo });
      }
    }
    this.entries = entries;
    this.states = states;
  }

  private stateOf(entry: Entry): FlowState {
    return this.states.get(entry.repo.dir)?.flows[entry.name] ?? {};
  }

  private async write(entry: Entry, change: NonNullable<Parameters<typeof updateState>[1]['flows']>[string]): Promise<void> {
    const dir = entry.repo.dir;
    this.states.set(dir, await updateState(dir, { flows: { [entry.name]: change } }));
  }

  private async recordSeen(): Promise<void> {
    for (const entry of this.entries) {
      if (entry.ok && !this.stateOf(entry).firstSeen) await this.write(entry, { firstSeen: now() });
    }
  }

  private async removeExpired(): Promise<void> {
    const days = vscode.workspace.getConfiguration('codeFlows').get<number>('retentionDays', 30);
    for (const [dir, state] of this.states) {
      const flows = this.entries.filter((e) => e.ok && e.repo.dir === dir);
      for (const name of expired(flows.map((e) => e.name), state, days, Date.now())) {
        const entry = flows.find((e) => e.name === name)!;
        await this.trash(entry).catch((error) => console.error('Code Flows:', error));
      }
    }
  }

  private async trash(entry: Entry): Promise<void> {
    await vscode.workspace.fs.delete(vscode.Uri.file(entry.path), { useTrash: true });
    this.states.set(entry.repo.dir, await updateState(entry.repo.dir, { remove: [entry.name] }));
    this.entries = this.entries.filter((e) => e !== entry);
    this.known.delete(entry.path);
  }

  private scan(): Promise<void> {
    return this.enqueue(async () => {
      await this.read();
      const fresh = this.entries.filter((e) => e.ok && !this.known.has(e.path)).sort((a, b) => b.modified - a.modified);
      for (const entry of fresh) this.known.add(entry.path);
      await this.recordSeen();
      this.syncActive();
      this.changed.fire();
      if (fresh[0]) {
        this.pending = fresh[0].path;
        const focused = vscode.window.state.focused || this.context.extensionMode === vscode.ExtensionMode.Test;
        if (focused) await this.openPending();
      }
    });
  }

  /** A window that was not focused opens the new flow later, unless another window did. */
  private async openPending(): Promise<void> {
    const entry = this.entries.find((e) => e.path === this.pending);
    this.pending = undefined;
    if (!entry) return;
    this.states.set(entry.repo.dir, await readState(entry.repo.dir));
    if (!this.stateOf(entry).lastOpened) await this.open(entry.path);
  }

  /** Follows the file of the open flow. A broken rewrite keeps the last good version on screen. */
  private syncActive(): void {
    const active = this.active;
    if (!active) return;
    const entry = this.entries.find((e) => e.path === active.entry.path);
    if (!entry) return this.close();
    active.entry = entry;
    active.state = this.stateOf(entry);
    if (!entry.ok || JSON.stringify(entry.flow) === JSON.stringify(active.flow)) return;
    active.flow = entry.flow;
    active.results.clear();
    const steps = allSteps(entry.flow);
    if (!steps.some((s) => s.id === active.position.current)) active.position = { current: steps[0]!.id, history: [] };
    active.position.history = active.position.history.filter((id) => steps.some((s) => s.id === id));
    this.update();
    void this.refreshAll();
  }

  async open(path: string): Promise<void> {
    const entry = this.entries.find((e) => samePath(e.path, path));
    if (!entry) return;
    if (!entry.ok) {
      void vscode.window.showErrorMessage(`Code Flows: ${entry.name}: ${entry.error}`);
      return;
    }
    this.showList = false;
    if (this.active?.entry.path !== entry.path) {
      this.active = {
        entry,
        flow: entry.flow,
        position: { current: allSteps(entry.flow)[0]!.id, history: [] },
        state: this.stateOf(entry),
        results: new Map(),
        runs: new Map(),
      };
      await this.setContext(true);
      const time = now();
      await this.write(entry, { firstSeen: time, lastOpened: time });
      if (this.active?.entry !== entry) return;
      this.active.state = this.stateOf(entry);
    }
    this.update();
    void this.refreshAll();
    await this.showView();
    void this.reveal(false);
  }

  close(): void {
    this.active = undefined;
    this.showList = false;
    void this.setContext(false);
    this.update();
  }

  private setContext(active: boolean): Thenable<unknown> {
    return vscode.commands.executeCommand('setContext', 'codeFlows.active', active);
  }

  private update(): void {
    this.paint();
    this.changed.fire();
  }

  private paint(): void {
    const a = this.active;
    this.marks.apply(a && { steps: openSteps(a), current: a.position.current, results: a.results });
  }

  /** Resolves one step again. A run that a newer one overtakes hands over to it. */
  private resolve(step: Step): Promise<Resolved | undefined> {
    const active = this.active;
    if (!active) return Promise.resolve(undefined);
    const flow = active.flow;
    const run: Promise<Resolved | undefined> = (async () => {
      await undefined; // So that `run` is in the map before anything asks whether it is stale.
      const gone = () => this.active !== active || active.flow !== flow;
      const stale = () => gone() || active.runs.get(step.id) !== run;
      const saved = active.state.steps?.[step.id];
      const baseline = saved?.of === baselineKey(step) ? saved : undefined;
      const moved = baseline?.moved ? { file: baseline.moved, line: baseline.movedLine } : undefined;
      const result = await resolveStep(active.entry.repo.root, step, moved, stale);
      if (stale()) return gone() ? undefined : active.runs.get(step.id);
      active.results.set(step.id, result);
      if (result.status === 'ok' && !baseline?.hash) {
        await this.saveBaseline(active, step, { hash: result.hash }, false);
      }
      this.update();
      return result;
    })();
    active.runs.set(step.id, run);
    return run;
  }

  private async saveBaseline(active: Active, step: Step, change: Partial<StepBaseline>, replace: boolean): Promise<void> {
    const saved = active.state.steps?.[step.id];
    const kept = saved?.of === baselineKey(step) ? saved : undefined;
    const entry = { ...kept, ...change, of: baselineKey(step), replace };
    await this.write(active.entry, { steps: { [step.id]: entry } });
    active.state = this.stateOf(active.entry);
  }

  private async refresh(): Promise<void> {
    await Promise.all((this.active ? openSteps(this.active) : []).map((step) => this.resolve(step)));
  }

  /** The open part first, then the others: they need their baseline from now on, not from the first visit. */
  private async refreshAll(): Promise<void> {
    const active = this.active;
    if (!active) return;
    const { flow } = active;
    await this.refresh();
    if (this.active !== active || active.flow !== flow) return;
    await Promise.all(allSteps(flow).filter((s) => !active.results.has(s.id)).map((step) => this.resolve(step)));
  }

  private scheduleRefresh(): void {
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => void this.refresh(), 300);
  }

  private edited(document: vscode.TextDocument): void {
    const active = this.active;
    if (!active || document.uri.scheme !== 'file') return;
    const { root } = active.entry.repo;
    const path = document.uri.fsPath;
    const steps = openSteps(active);
    const results = steps.flatMap((s) => active.results.get(s.id) ?? []);
    const inFlow = results.some((r) => samePath(r.uri.fsPath, path)) || steps.some((s) => samePath(`${root}/${s.file}`, path));
    // A missing function may have been pasted into any other file.
    const couldAppear = results.some((r) => r.status === 'missing') && relativeTo(root, path) !== undefined;
    if (inFlow || couldAppear) this.scheduleRefresh();
  }

  /** Makes `position` current and shows that step in the editor. */
  private async move(position: Position, keepFocus: boolean): Promise<void> {
    const active = this.active;
    if (!active) return;
    const part = openPart(active);
    active.position = position;
    this.showList = false;
    this.update();
    // Edits refresh only the open part, so another one can be out of date.
    if (openPart(active) !== part) void this.refresh();
    await this.reveal(keepFocus);
  }

  private async reveal(keepFocus: boolean): Promise<void> {
    const active = this.active;
    if (!active) return;
    const turn = ++this.reveals;
    const step = openSteps(active).find((s) => s.id === active.position.current)!;
    const result = await this.resolve(step);
    if (turn !== this.reveals || this.active !== active || !result?.range || !result.name) return;
    const document = await vscode.workspace.openTextDocument(result.uri);
    const editor = await vscode.window.showTextDocument(document, { preserveFocus: keepFocus });
    const call = result.calls.find((c) => c.to === step.next[0]?.to)?.range?.start;
    const target = call ?? result.name;
    const visible = editor.visibleRanges[0];
    const height = visible ? visible.end.line - visible.start.line : 30;
    const top = new vscode.Position(Math.max(result.name.line - 1, 0), 0);
    const fits = target.line - top.line < height - 2;
    editor.selection = new vscode.Selection(target, target);
    editor.revealRange(
      new vscode.Range(fits ? top : target, fits ? top : target),
      fits ? vscode.TextEditorRevealType.AtTop : vscode.TextEditorRevealType.InCenter,
    );
    this.paint();
  }

  select(id: string, keepFocus: boolean): Promise<void> {
    const active = this.active;
    if (!active || partOf(active.flow, id) < 0) return Promise.resolve();
    return this.move(goTo(active.position, id), keepFocus);
  }

  walk(direction: 'next' | 'previous'): Promise<void> {
    const active = this.active;
    if (!active) return Promise.resolve();
    return this.move((direction === 'next' ? next : previous)(active.flow, active.position), false);
  }

  async recheck(id = this.active?.position.current): Promise<void> {
    const active = this.active;
    const step = active && openSteps(active).find((s) => s.id === id);
    const result = step && (await this.resolve(step));
    if (!active || !step || result?.status !== 'ok') return;
    await this.saveBaseline(active, step, { hash: result.hash }, true);
    this.update();
  }

  private async accept(id: string, index: number): Promise<void> {
    const active = this.active;
    const step = active && openSteps(active).find((s) => s.id === id);
    const place = active?.results.get(id)?.candidates[index];
    if (!active || !step || !place) return;
    await this.saveBaseline(active, step, { moved: place.file, movedLine: place.line }, true);
    await this.select(id, true);
  }

  private async pin(id: string): Promise<void> {
    const entry = this.entries.find((e) => e.path === id);
    if (!entry?.ok) return;
    await this.write(entry, { pinned: !this.stateOf(entry).pinned });
    if (this.active?.entry.path === id) this.active.state = this.stateOf(entry);
    this.changed.fire();
  }

  private async remove(id: string): Promise<void> {
    const entry = this.entries.find((e) => e.path === id);
    if (!entry) return;
    const title = entry.ok ? entry.flow.title : entry.name;
    const yes = 'Move to Trash';
    const answer = await vscode.window.showWarningMessage(`Delete the flow "${title}"?`, { modal: true }, yes);
    if (answer !== yes) return;
    await this.trash(entry).catch((error) => vscode.window.showErrorMessage(`Code Flows: ${(error as Error).message}`));
    this.syncActive();
    this.changed.fire();
  }

  async copyInstructions(): Promise<void> {
    const file = vscode.Uri.joinPath(this.context.extensionUri, 'skills', 'flow-instructions.md');
    let text = new TextDecoder().decode(await vscode.workspace.fs.readFile(file));
    if (vscode.workspace.getConfiguration('codeFlows').get<string>('storagePath')) {
      text = `On this machine, use \`${storageRoot()}\` in place of \`~/.code-flows\`.\n\n${text}`;
    }
    await vscode.env.clipboard.writeText(text);
    void vscode.window.showInformationMessage('Code Flows: instructions copied. Paste them into your agent.');
  }

  handle(message: Message): Promise<unknown> | void {
    switch (message.type) {
      case 'ready':
        return this.changed.fire();
      case 'back':
        this.showList = true;
        return this.changed.fire();
      case 'close':
        return this.close();
      case 'copy':
        return this.copyInstructions();
      case 'open':
        return this.open(message.id);
      case 'pin':
        return this.pin(message.id);
      case 'delete':
        return this.remove(message.id);
      case 'select':
        return this.select(message.step, true);
      case 'recheck':
        return this.recheck(message.step);
      case 'accept':
        return this.accept(message.step, message.index);
    }
  }

  /** Pinned first, then newest first. */
  list() {
    return this.entries
      .map((entry) => ({
        id: entry.path,
        title: entry.ok ? entry.flow.title : entry.name,
        date: /^\d{4}-\d\d-\d\d/.exec(entry.name)?.[0] ?? new Date(entry.modified).toISOString().slice(0, 10),
        parts: entry.ok ? entry.flow.parts.length : 0,
        steps: entry.ok ? allSteps(entry.flow).length : 0,
        pinned: !!this.stateOf(entry).pinned,
        active: entry.path === this.active?.entry.path,
        error: entry.ok ? undefined : entry.error,
        time: (entry.ok && Date.parse(entry.flow.createdAt)) || entry.modified,
      }))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.time - a.time)
      .map(({ time: _, ...item }) => item);
  }

  private status(active: Active, step: Step): StepStatus {
    const result = active.results.get(step.id);
    if (!result) return 'loading';
    const saved = active.state.steps?.[step.id];
    const differs = saved?.of === baselineKey(step) && saved.hash !== undefined && saved.hash !== result.hash;
    return result.status === 'ok' && differs ? 'changed' : result.status;
  }

  /** The steps of the open part. */
  steps(): Record<string, StepView> {
    const active = this.active;
    if (!active) return {};
    const steps = openSteps(active);
    const byId = new Map(steps.map((s) => [s.id, s]));
    return Object.fromEntries(
      stepOrder(steps).map((id, i) => {
        const step = byId.get(id)!;
        const result = active.results.get(step.id);
        const view: StepView = {
          number: i + 1,
          symbol: step.symbol,
          file: result?.file ?? step.file,
          line: result?.name ? result.name.line + 1 : step.line,
          status: this.status(active, step),
          note: step.note,
          lostCalls: result?.range ? result.calls.filter((c) => !c.range).map((c) => c.call) : [],
          candidates: (result?.candidates ?? []).map((c) => ({ file: c.file, line: c.line + 1 })),
        };
        return [step.id, view];
      }),
    );
  }

  get current(): { id: string; flow: Flow; position: Position } | undefined {
    const a = this.active;
    return a && { id: a.entry.path, flow: a.flow, position: a.position };
  }

  view(): ViewModel {
    const a = this.active;
    if (!a || this.showList) return { kind: 'list', flows: this.list(), hasFolder: this.repos.length > 0 };
    return {
      kind: 'flow',
      id: a.entry.path,
      title: a.flow.title,
      summary: a.flow.summary,
      pinned: !!a.state.pinned,
      current: a.position.current,
      parts: a.flow.parts.map((p) => ({ title: p.title, summary: p.summary, first: p.steps[0]!.id, steps: p.steps.length })),
      part: openPart(a),
      rows: layout(openSteps(a)),
      steps: this.steps(),
    };
  }

  dispose(): void {
    clearTimeout(this.refreshTimer);
    clearTimeout(this.scanTimer);
    this.watcher?.close();
    this.active = undefined;
    for (const item of this.subscriptions) item.dispose();
  }
}
