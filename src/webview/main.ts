import type { Message } from '../core/messages';
import { listMeta, type ListItem, type StepView, type ViewModel } from '../core/model';
import type { Row } from '../core/layout';

declare function acquireVsCodeApi(): { postMessage(message: Message): void };

const api = acquireVsCodeApi();
const app = document.getElementById('app')!;
let shown = '';
let shownPart = '';

type Child = Node | string | undefined | false;

/** All flow text goes in as text nodes, never as HTML. */
function h(tag: string, props: Record<string, string> = {}, ...children: Child[]): HTMLElement {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) element.setAttribute(name, value);
  element.append(...children.filter((c): c is Node | string => !!c));
  return element;
}

const ICONS = {
  back: 'M10 3 5 8l5 5',
  close: 'M4 4l8 8M12 4l-8 8',
  pin: 'M6 2h4l-.5 4.5L12 9H4l2.5-2.5zM8 9v5',
  trash: 'M3 4h10M6 4V2.5h4V4M4.5 4l.5 9.5h6l.5-9.5',
  down: 'M6 0v13M2.5 9.5 6 13l3.500-3.500',
  branch: 'M6 0v7h7M9.500 3.500 13 7l-3.500 3.500',
};

function icon(name: keyof typeof ICONS, size = '0 0 16 16'): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', size);
  svg.setAttribute('class', `icon icon-${name}`);
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

function button(props: Record<string, string>, message: Message, ...children: Child[]): HTMLElement {
  const element = h('button', { type: 'button', ...props }, ...children);
  element.addEventListener('click', () => api.postMessage(message));
  return element;
}

const iconButton = (name: keyof typeof ICONS, label: string, message: Message, extra: Record<string, string> = {}) =>
  button({ class: 'iconButton', title: label, 'aria-label': label, 'data-key': `${label}:${'id' in message ? message.id : ''}`, ...extra }, message, icon(name));

const pinButton = (id: string, pinned: boolean) =>
  iconButton('pin', pinned ? 'Unpin' : 'Pin', { type: 'pin', id }, { 'aria-pressed': String(pinned) });

function listRow(item: ListItem): HTMLElement {
  const meta = item.error ?? listMeta(item);
  const main = [h('span', { class: 'name', title: item.title }, item.title), h('span', { class: 'meta' }, meta)];
  return h(
    'li',
    { class: `row${item.error ? ' broken' : ''}${item.active ? ' active' : ''}` },
    item.error
      ? h('div', { class: 'open' }, ...main)
      : button({ class: 'open', 'data-key': `open:${item.id}`, ...(item.active ? { 'aria-current': 'true' } : {}) }, { type: 'open', id: item.id }, ...main),
    !item.error && pinButton(item.id, item.pinned),
    iconButton('trash', 'Delete', { type: 'delete', id: item.id }),
  );
}

function list(model: ViewModel & { kind: 'list' }): Node[] {
  if (model.flows.length) return [h('ul', { class: 'flows', 'aria-label': 'Flows' }, ...model.flows.map(listRow))];
  return [
    h(
      'div',
      { class: 'empty' },
      h('p', {}, model.hasFolder ? 'No flows for this repo yet.' : 'Open a folder to see its flows.'),
      h('p', {}, 'Ask your agent for one. In Claude Code, type ', h('code', {}, '/flow <feature>'), '.'),
      button({ class: 'textButton', 'data-key': 'copy' }, { type: 'copy' }, 'Copy instructions for other agents'),
    ),
  ];
}

const STATUS_TEXT: Record<StepView['status'], string> = {
  loading: 'loading',
  ok: '',
  changed: 'changed',
  missing: 'missing',
  approximate: 'approximate',
};
const STATUS_MARK: Record<StepView['status'], string> = { loading: '…', ok: '', changed: '⚠', missing: '✖', approximate: '≈' };

/** The ellipsis takes the start, so that `end` (the method name, the line number) stays readable. */
const cut = (kind: string, start: string, end: string) =>
  h('span', { class: `${kind} cut` }, h('span', {}, start), h('span', {}, end));

function detail(id: string, step: StepView): HTMLElement {
  const lines: Child[] = [h('p', {}, step.note)];
  if (step.status === 'loading') lines.push(h('p', { class: 'hint' }, 'Waiting for the language server…'));
  if (step.status === 'approximate') lines.push(h('p', { class: 'hint' }, 'No symbols for this file: only the line is marked.'));
  if (step.status === 'changed') {
    lines.push(
      h('p', { class: 'hint warning' }, 'The code changed since this flow was first opened.'),
      button({ class: 'textButton', 'data-key': `recheck:${id}` }, { type: 'recheck', step: id }, 'Accept current code'),
    );
  }
  if (step.status === 'missing') {
    lines.push(h('p', { class: 'hint error' }, `${step.symbol} is not in ${step.file}.`));
    step.candidates.forEach((c, index) =>
      lines.push(
        button({ class: 'textButton', title: `${c.file}:${c.line}`, 'data-key': `accept:${id}:${index}` }, { type: 'accept', step: id, index }, `Found at ${c.file.split('/').pop()}:${c.line}, use this?`),
      ),
    );
  }
  for (const call of step.lostCalls) lines.push(h('p', { class: 'hint' }, 'Call not found: ', h('code', {}, call)));
  return h('div', { class: 'detail' }, ...lines);
}

function diagram(model: ViewModel & { kind: 'flow' }): HTMLElement {
  const rows = model.rows.map((row: Row) => {
    const item = h('li', { class: row.depth ? 'branched' : '' });
    item.style.setProperty('--depth', String(Math.min(row.depth, 4)));
    if (row.kind === 'link') {
      const target = model.steps[row.to]!;
      const text = `${row.back ? '↺' : '→'} step ${target.number}`;
      item.append(
        button(
          { class: 'link', title: `${text}: ${target.symbol}`, 'data-key': `link:${row.from}:${row.to}` },
          { type: 'select', step: row.to },
          text,
          row.label && h('span', { class: 'label' }, row.label),
        ),
      );
      return item;
    }
    const step = model.steps[row.id]!;
    if (row.from !== undefined) {
      const branched = model.rows.some((r) => r.kind === 'step' && r.id === row.from && r.depth < row.depth);
      item.append(
        h('div', { class: 'edge' }, icon(branched ? 'branch' : 'down', '0 0 14 14'), h('span', { class: 'label', title: row.label ?? '' }, row.label ?? '')),
      );
    }
    if (row.unlinked) item.append(h('div', { class: 'edge unlinked' }, 'not linked'));
    const current = row.id === model.current;
    const file = step.file.split('/').pop()!;
    const dot = step.symbol.lastIndexOf('.') + 1;
    const state = STATUS_TEXT[step.status];
    item.append(
      button(
        {
          class: `step ${step.status}`,
          title: `${step.symbol}\n${step.file}:${step.line}${state ? `\n${state}` : ''}`,
          'data-key': `step:${row.id}`,
          'data-step': row.id,
          ...(current ? { 'aria-current': 'step' } : {}),
        },
        { type: 'select', step: row.id },
        h('span', { class: 'number' }, String(step.number)),
        cut('name', step.symbol.slice(0, dot), step.symbol.slice(dot)),
        h('span', { class: 'mark', title: state }, STATUS_MARK[step.status]),
        cut('meta', file, `:${step.line}`),
        state && h('span', { class: 'srOnly' }, state),
      ),
    );
    if (current) item.append(detail(row.id, step));
    return item;
  });
  const listElement = h('ol', { class: 'diagram', 'aria-label': 'Steps' }, ...rows);
  // Up and down move between the boxes.
  listElement.addEventListener('keydown', (event) => {
    const move = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!move) return;
    const boxes = [...listElement.querySelectorAll<HTMLElement>('.step')];
    const at = boxes.indexOf(document.activeElement as HTMLElement);
    boxes[at + move]?.focus();
    if (at >= 0) event.preventDefault();
  });
  return listElement;
}

/** All parts one under the other, with the diagram in the open one. The part after it is the way on. */
function parts(model: ViewModel & { kind: 'flow' }): HTMLElement {
  const items = model.parts.map((part, index) => {
    const open = index === model.part;
    const next = index === model.part + 1;
    const heading = button(
      {
        class: `part${next ? ' next' : ''}`,
        title: part.title,
        'aria-expanded': String(open),
        'data-key': `part:${index}`,
        ...(open ? { 'data-part': 'open' } : {}),
      },
      { type: 'select', step: part.first },
      h('span', { class: 'partNumber' }, `${next ? 'Next: part' : 'Part'} ${index + 1}/${model.parts.length}`),
      h('span', { class: 'partTitle' }, part.title),
      next && icon('down', '0 0 14 14'),
    );
    return h('li', {}, heading, ...(open ? [part.summary && h('p', { class: 'summary' }, part.summary), diagram(model)] : []));
  });
  return h('ol', { class: 'parts', 'aria-label': 'Parts' }, ...items);
}

function flow(model: ViewModel & { kind: 'flow' }): Node[] {
  return [
    h(
      'header',
      {},
      iconButton('back', 'Back to all flows', { type: 'back' }),
      h('h1', { title: model.title }, model.title),
      pinButton(model.id, model.pinned),
      iconButton('close', 'Close flow', { type: 'close' }),
    ),
    ...(model.summary ? [h('p', { class: 'summary' }, model.summary)] : []),
    model.parts.length > 1 ? parts(model) : diagram(model),
  ];
}

function render(model: ViewModel): void {
  const focused = (document.activeElement as HTMLElement | null)?.dataset.key;
  const scroll = document.scrollingElement!.scrollTop;
  app.replaceChildren(...(model.kind === 'list' ? list(model) : flow(model)));
  document.scrollingElement!.scrollTop = scroll;
  if (focused) app.querySelector<HTMLElement>(`[data-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  // Scroll only when the current step changes, not on every update.
  const at = model.kind === 'flow' ? `${model.id}#${model.current}` : '';
  const part = model.kind === 'flow' ? `${model.id}#${model.part}` : '';
  if (model.kind === 'flow' && at !== shown) {
    // Another part: start at its heading. The part above may just have closed.
    if (part !== shownPart) app.querySelector('[data-part="open"]')?.scrollIntoView({ block: 'start' });
    app.querySelector(`[data-step="${CSS.escape(model.current)}"]`)?.scrollIntoView({ block: 'nearest' });
  }
  shown = at;
  shownPart = part;
}

window.addEventListener('message', (event: MessageEvent<ViewModel>) => render(event.data));
api.postMessage({ type: 'ready' });
