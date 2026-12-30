// Renders the built webview with sample data at both widths and themes, into .tmp/.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { layout } from '../src/core/layout.ts';

const BROWSER = process.env.BROWSER_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

const themes = {
  dark: {
    foreground: '#cccccc', 'sideBar-background': '#181818', descriptionForeground: '#9d9d9d', focusBorder: '#0078d4',
    'editorWidget-background': '#202020', 'widget-border': '#313131', 'list-hoverBackground': '#2a2d2e',
    'list-inactiveSelectionBackground': '#37373d', 'editorWarning-foreground': '#cca700', errorForeground: '#f85149',
    'textLink-foreground': '#4daafc', 'button-secondaryBackground': '#313131', 'button-secondaryForeground': '#cccccc',
    'tree-indentGuidesStroke': '#585858', 'button-background': '#0078d4', 'button-foreground': '#ffffff',
  },
  light: {
    foreground: '#3b3b3b', 'sideBar-background': '#f8f8f8', descriptionForeground: '#5f5f5f', focusBorder: '#005fb8',
    'editorWidget-background': '#ffffff', 'widget-border': '#e5e5e5', 'list-hoverBackground': '#f2f2f2',
    'list-inactiveSelectionBackground': '#e4e6f1', 'editorWarning-foreground': '#946800', errorForeground: '#c72e0f',
    'textLink-foreground': '#005fb8', 'button-secondaryBackground': '#e5e5e5', 'button-secondaryForeground': '#3b3b3b',
    'tree-indentGuidesStroke': '#a9a9a9', 'button-background': '#005fb8', 'button-foreground': '#ffffff',
  },
};

const step = (id, symbol, ...next) => ({ id, symbol, file: 'a.ts', line: 1, note: '', next: next.map(([to, label]) => ({ to, label })) });
const steps = [
  step('1', 'save', ['2', 'calls']),
  step('2', 'saveStoryDraft', ['3', 'PUT stories/:area/draft']),
  step('3', 'StoriesController.saveDraft', ['4', 'calls']),
  step('4', 'saveDraft', ['5', 'reads the story'], ['6', 'when the draft is in conflict'], ['1', 'retry']),
  step('5', 'keep'),
  step('6', 'aVeryLongFunctionNameThatCannotFitInANarrowSidebarAtAll'),
];
const view = (number, symbol, file, line, status, extra = {}) => ({
  number, symbol, file, line, status, note: 'Writes the one draft of the area, and refuses when the live version changed.',
  lostCalls: [], candidates: [], ...extra,
});
const parts = [
  { title: 'Open the story', first: '0', steps: 8 },
  { title: 'Edit and save the draft, with a title that needs two lines', summary: 'Starts when the admin types.', first: '1', steps: 6 },
  { title: 'Publish', first: '7', steps: 11 },
  { title: 'Read in the game', first: '8', steps: 4 },
];
const flow = (current, over = {}) => ({
  kind: 'flow', id: 'f', title: 'Save story draft with a rather long title', pinned: true, current,
  summary: 'The story editor sends the draft to the API.',
  parts: parts.slice(1, 2), part: 0, rows: layout(steps),
  steps: {
    1: view(1, 'save', 'client/src/story.tsx', 247, 'ok'),
    2: view(2, 'saveStoryDraft', 'client/src/stories.service.ts', 194, 'changed', { lostCalls: ['axios.put(url, body)'] }),
    3: view(3, 'StoriesController.saveDraft', 'server/stories.controller.ts', 60, 'ok'),
    4: view(4, 'saveDraft', 'server/stories.service.ts', 203, 'loading'),
    5: view(5, 'keep', 'server/stories.service.ts', 120, 'missing', { candidates: [{ file: 'server/storyReader.ts', line: 12 }] }),
    6: view(6, 'aVeryLongFunctionNameThatCannotFitInANarrowSidebarAtAll', 'client/src/conflict.tsx', 8, 'approximate'),
  },
  ...over,
});
const item = (id, title, over = {}) => ({ id, title, date: '2026-12-30', parts: 1, steps: 6, pinned: false, active: false, ...over });
const pages = {
  'flow-changed': flow('2'),
  'flow-missing': flow('5'),
  'flow-parts': flow('4', { parts, part: 1 }),
  list: {
    kind: 'list', hasFolder: true,
    flows: [
      item('a', 'Save story draft', { pinned: true, active: true }),
      item('b', 'A flow with a title that is much too long for the sidebar', { parts: 3, steps: 31 }),
      item('c', '2026-12-29-broken.json', { steps: 0, error: 'step "3": "file" must be a path inside the repo, relative to its root' }),
    ],
  },
  empty: { kind: 'list', hasFolder: true, flows: [] },
};

const css = readFileSync('media/view.css', 'utf8');
const script = readFileSync('dist/webview.js', 'utf8').replace(/<\/script/g, '<\\/script');

function frame(model, theme, width) {
  const vars = Object.entries(themes[theme]).map(([k, v]) => `--vscode-${k}:${v}`).join(';');
  const html = `<!DOCTYPE html><style>:root{${vars};--vscode-font-family:'Segoe UI';--vscode-font-size:13px;color-scheme:${theme}}
html{background:var(--vscode-sideBar-background)}${css}</style><main id="app"></main>
<script>window.acquireVsCodeApi=()=>({postMessage(){}})</script><script>${script}</script>
<script>window.postMessage(${JSON.stringify(model)},'*')</script>`;
  return `<figure><figcaption>${theme} ${width}px</figcaption><iframe width="${width}" height="760" srcdoc="${html.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></iframe></figure>`;
}

mkdirSync('.tmp', { recursive: true });
const profile = mkdtempSync(join(tmpdir(), 'cf-shot-'));
for (const [name, model] of Object.entries(pages)) {
  const page = resolve('.tmp', `${name}.html`);
  const frames = ['dark', 'light'].flatMap((theme) => [220, 320].map((width) => frame(model, theme, width)));
  writeFileSync(page, `<!DOCTYPE html><body style="display:flex;gap:12px;margin:8px;background:#888;font:12px sans-serif"><style>figure{margin:0}iframe{border:0;display:block}</style>${frames.join('')}`);
  const shot = resolve('.tmp', `${name}.png`);
  execFileSync(BROWSER, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--user-data-dir=${profile}`, '--window-size=1136,800', '--virtual-time-budget=2000', `--screenshot=${shot}`, pathToFileURL(page).href], { stdio: 'ignore' });
  console.log(shot);
}
rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
