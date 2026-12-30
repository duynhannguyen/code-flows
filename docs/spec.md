# Code Flows: v1 spec

A local VS Code extension. An AI agent writes a "flow" (how a feature runs, function by function) to a JSON file outside the repo. The extension shows it as a diagram in the sidebar, tints every function in the flow, marks the call that leads to the next step, and lets the user walk it with the keyboard.

**Problem it solves:** the user asks an AI how a feature works, gets a list of `file:line` links, and gets lost in long files, so has to go back to the chat to click the links again.

## Stack

- TypeScript (strict), esbuild bundle, pnpm. No runtime dependencies. `engines.vscode`: `^1.100.0`.
- Webview view: plain HTML/CSS/TS, SVG for connectors. No React, no Mermaid.
- Vitest for pure logic. `@vscode/test-cli` + `@vscode/test-electron` for tests in a real VS Code.
- Package to `.vsix` with `@vscode/vsce`. Publisher `local-nhan`, name `code-flows`, display name `Code Flows`, private, UNLICENSED.
- Must work on Windows (primary). Path compares must ignore drive-letter case and slash direction.

## Storage

Root: `~/.code-flows/` (setting `codeFlows.storagePath` overrides it; tests use this). Nothing is ever written to the user's repo.

```
~/.code-flows/<repo-name>/<yyyy-mm-dd>-<slug>.json   written by the AI, never changed by the extension
~/.code-flows/<repo-name>/.state.json                written by the extension only
```

`<repo-name>` = basename of the parent folder of the absolute git common dir (`git rev-parse --path-format=absolute --git-common-dir`). All worktrees of a repo therefore share one list. Not a git repo: basename of the workspace folder. Multi-root workspaces: load flows for every folder; resolve files against the folder the flow belongs to.

### Flow file (schema version 1)

```json
{
  "version": 1,
  "title": "Save story draft",
  "summary": "optional, one or two sentences",
  "repo": "D:/work/shop/.git",
  "commit": "4f2a9c1",
  "createdAt": "2026-12-30T10:00:00Z",
  "steps": [
    {
      "id": "1",
      "symbol": "save",
      "file": "client/src/pages/story.tsx",
      "line": 247,
      "note": "What this step does, in one sentence",
      "next": [
        { "to": "2", "call": "saveStoryDraft(area, sending)", "label": "calls" }
      ]
    }
  ]
}
```

- `repo` optional: absolute git common dir. When present and different from the workspace's, the flow is not listed (two repos can share a basename).
- `file` is relative to the repo root, `/` separators. Reject absolute paths and paths that leave the root (`..`).
- `line` is 1-based, a hint only.
- `symbol` can be qualified (`Class.method`) or bare.
- `next` optional. All steps this one leads to, in the order the code runs them. A step that runs only in some cases has the condition in its `label`. `call` and `label` are optional. `to` can point back to an earlier step (loop).
- The first step is the start.
- A long feature has `parts` in place of `steps`: a list of `{ "title", "summary"?, "steps" }`, in the order the user meets them. One file = one flow, so pin, delete and retention act on all parts. `steps` and `parts` together are an error. Ids are unique per part, and `to` stays in the part; the extension puts the part number in front (`2.1`) to make them unique in the flow.
- Validate by hand with clear messages (which step, which field). A broken file shows in the history list as an error row with the message; it must never break the other flows. An editor may read a half-written file: debounce the watcher and retry once before showing an error.

### State file

Per flow: `pinned`, `firstSeen`, `lastOpened`, and per step the baseline `hash`. The baseline is taken when the extension first resolves the step, because an AI cannot compute a hash reliably. Hash: sha256 of the function text with line endings and all runs of whitespace normalised, so a reformat or CRLF change is not a change. Write atomically (temp file + rename). Two VS Code windows can be open: re-read and merge before write.

Retention: on activation, unpinned flows that were not opened for `codeFlows.retentionDays` (default 30, 0 = never) move to the OS trash (`vscode.workspace.fs.delete` with `useTrash: true`). Count from the later of `lastOpened` and `firstSeen`. Never touch files that are not valid flow files.

## Finding the function

Use `vscode.executeDocumentSymbolProvider`. Match by **name, not kind**: `const save = async () => {}` inside a component can be a Constant or Variable. Names can be decorated by the language server (`save() callback`, `useCallback() callback`).

1. Collect all symbols whose name matches the last part of `symbol`. If qualified, prefer those whose ancestors match the qualifier.
2. More than one: choose the one that contains `line`, else the nearest start line.
3. None in that file: state `missing`. Then search the workspace symbol provider for the exact name and offer the hits as "found at X, use this?". Never switch file automatically. An accepted new place is stored in `.state.json`, not in the flow file.
4. The language server can be slow to start: an empty or undefined result is not `missing` at once. Retry with backoff for about 10 s. During that time the state is `loading`. If the file has no symbol provider at all, find the symbol name as text near `line`, tint only that line, and use state `approximate`.

Step states: `loading`, `ok`, `changed` (hash differs), `missing`, `approximate`. A function that only moved inside its file is `ok` with no warning.

**The call site:** search `call` as text inside the function range only, whitespace-insensitive (a call can span lines in the source and be one line in the JSON). More than one match: mark the first. No match: no call mark, and the step gets a small "call not found" hint in the detail area; do not fail.

## Editor marks

Only one flow is active at a time. For every visible editor that shows a file of the active flow:

- Every function in the flow: light whole-line background.
- Current step: stronger background.
- Call site: box around the call expression only (outline + background), an arrow icon in the gutter of its first line, and faint italic text after its last line: `→ step 3: LoginController.post`. If the function calls several steps, mark each.
- Hover on the call: the label, the note of the target step, and a command link "Go to step 3".
- Scrollbar: `overviewRulerColor` for all functions, another colour for the current one. (The VS Code API has no minimap option for extension decorations. Do not try.)
- Colours are contributed theme colours (`codeFlows.*`) with dark, light and high-contrast defaults, so the user can change them in settings.

Re-resolve (debounced) on document edit, on editor change, and on active flow file change. Closing the flow (✕ or command) clears every mark. Dispose everything.

## Sidebar

Activity bar container "Code Flows", one webview view with two states:

**History list:** flows of this repo, newest first, pinned first. Each row: title, date, part count (when there are several), step count, pin button, delete button (to trash, with confirm). Empty state says how to make a flow (`/flow <feature>`), with a button that copies the generic instruction for other agents.

**Flow:** header with back, title, pin, ✕. Vertical diagram, because the sidebar is narrow:

- One box per step: number, symbol, `file.ts:line` (file name only, full path in the tooltip), state mark (⚠ changed, red missing).
- Steps run down in the order the code runs them, and are numbered in that order. A step that leads to one other continues straight down; one that leads to several shows each of them indented under it. Each edge shows its `label`. An edge back to an earlier step is a small link "↺ step 2", not a line that crosses the diagram.
- A flow with parts shows all of them one under the other, as one group. Only the part of the current step is open; it holds the diagram, numbered from 1. The part right after it is the prominent "Next: part 2/3" button, so it sits at the end of the diagram. Only the open part is marked in the editor. All parts are resolved when the flow opens, so that each has its baseline from then on.
- Selecting a box goes to the function and shows its note under the box. Current step is clearly marked and scrolled into view.
- `line` shown is the resolved line, not the hint.
- Works at 220 px width; long names use ellipsis with a tooltip.
- Keyboard usable, visible focus, correct ARIA, works in light, dark and high-contrast themes by VS Code CSS variables only.
- Flow text is AI-written: insert it with `textContent` only. Strict CSP with nonce. Validate messages from the webview.

When the AI writes a new valid flow file while the window is open, the view opens it automatically and goes to step 1. Files that existed at startup do not open automatically. If several windows show worktrees of the same repo, only the focused window opens it.

## Commands and keys

- `codeFlows.next` `Alt+]`, `codeFlows.previous` `Alt+[`. When: `codeFlows.active && !inlineSuggestionVisible` (VS Code uses the same keys for inline suggestions). Next goes to the step below in the diagram, so it misses none; after the last step of a part it goes to the first step of the next part. Previous returns to where the user came from (a walk history), else the step above.
- `codeFlows.goToStep` (quick pick), `codeFlows.close`, `codeFlows.open` (quick pick of history), `codeFlows.copyInstructions`, `codeFlows.recheck` (accept current code as the new baseline for the current step).
- Going to a step puts the call site or the function start in view, with the function's first line visible when it fits. It opens the file in the active group, reusing an open tab.

## Agent instructions

- `skills/flow/SKILL.md`: a Claude Code skill, only for explicit requests (`/flow <feature>`), not for general questions about code.
- `skills/flow-instructions.md`: the same content for any other agent (Codex, Cursor...), usable as pasted text.

They tell the agent to: trace the real code and open every function it lists; copy `call` exactly from the source; follow HTTP/event/queue hops to the handler and put the route or event in `label`; list `next` in the order the code runs, with the condition in `label` when a step runs only in some cases; at most about 12 steps, else split into parts in the same file, cut where something new starts the code; write notes in the user's language; work out `<repo-name>` with the git command above; write the file outside the repo in one write; never change the repo; then answer with the flow in short text too. Include the full schema and one short example.

## Tests that must exist

Pure (Vitest): validation messages; path escape rejection; repo-name derivation; symbol choice with duplicates, qualified names, and decorated names; hash ignores whitespace and CRLF; call search across lines and inside the range only; diagram layout with branch, loop, and unreachable step; parts with equal ids; the walk from one part to the next; retention picks; state merge.

In VS Code (fixture workspace, temp storage path): resolve in a `.ts` and a `.tsx` file (nested `const save = async () => {}` inside a component); function moved down 100 lines stays `ok`; edited body becomes `changed`; removed function becomes `missing`; moved to another file is offered; next/previous over a branch; new flow file auto-opens; walk to the next part marks only that part; broken JSON does not break others; close clears the active state.

## Out of scope

MCP server, Graphify, AI repair of old flows, team sharing, minimap.
