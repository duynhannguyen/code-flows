# Code Flows

A local VS Code extension. An AI agent writes a *flow* (how a feature runs, function by function) to a JSON file outside your repo. Code Flows draws it in the sidebar, tints every function of the flow, marks the call that leads to the next step, and lets you walk it with the keyboard.

Nothing is ever written to your repo.

![A flow in parts in the sidebar](docs/sidebar.png)

## Install

```sh
pnpm install
pnpm run package
code --install-extension code-flows-0.2.0.vsix
```

VS Code keeps extensions per profile. For a profile other than the default one, add `--profile <name>`, then run **Developer: Reload Window**.

For Claude Code, copy the skill: `cp -r skills/flow ~/.claude/skills/flow`.
For other agents, run **Code Flows: Copy Agent Instructions** and paste the text into the agent.

## Make a flow

In Claude Code, type `/flow <feature>`, for example `/flow save story draft`. The agent writes `~/.code-flows/<repo-name>/<yyyy-mm-dd>-<slug>.json`, and the window that shows the repo opens it at step 1. If the window has no focus, it opens the flow when you return to it.

A long feature is one flow in several parts. The sidebar shows the parts as one group with the diagram in the open part, and a button at its end goes to the next part. Pin and delete act on the whole flow.

The format is in [skills/flow-instructions.md](skills/flow-instructions.md), and there is an example in [examples/](examples/).

## Keys and commands

| Key | Command |
| --- | --- |
| `Alt+]` | Next step, from top to bottom through the whole diagram, then on to the next part |
| `Alt+[` | Previous step (back the way you came) |
| | Code Flows: Go to Step... / Open Flow... / Close Flow |
| | Code Flows: Accept Current Code of This Step |
| | Code Flows: Copy Agent Instructions |

The keys work while a flow is open and no inline suggestion is showing.

## Marks in the sidebar

| Mark | Meaning |
| --- | --- |
| ⚠ | The function changed since you first opened the flow |
| ✖ | The function is not in the file; if the name exists elsewhere, you can accept that place |
| ≈ | The file has no symbols, so only the line with the name is marked |
| … | Waiting for the language server |

## Settings

| Setting | Default | Meaning |
| --- | --- | --- |
| `codeFlows.storagePath` | `~/.code-flows` | Folder of the flow files (user settings only) |
| `codeFlows.retentionDays` | `30` | On start, unpinned flows not opened for this long move to the trash. `0` = never |

The colours are the `codeFlows.*` theme colours; change them with `workbench.colorCustomizations`.

## Develop

```sh
pnpm run check         # typecheck, unit tests, build
pnpm run test:vscode   # tests in a separate VS Code with its own profile
pnpm run screenshots   # the sidebar at 220 and 320 px, dark and light, into .tmp/ (needs Edge)
pnpm run package
```
