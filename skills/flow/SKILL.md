---
name: flow
description: Trace how a feature runs and save it as a flow for the Code Flows VS Code extension. Use only when the user explicitly asks with /flow <feature>, never for general questions about code.
argument-hint: <feature>
disable-model-invocation: true
---

# Write a code flow

A code flow is a JSON file that shows how one feature runs, function by function. The VS Code extension "Code Flows" reads it, draws it as a diagram and marks the functions in the editor. The user names the feature to trace.

Write a flow only when the user asks for one. A general question about code gets a normal answer.

## 1. Trace the real code

- Start where the feature starts (a button, a route, a command, a job).
- Open every function that you list and read it. Do not guess from names or from memory.
- Follow hops over HTTP, events and queues to the handler on the other side. Put the method and route, or the event name, in `label`.
- Keep the calls that matter for the feature, and leave out helpers, logs and branches that do not.
- Use about 12 steps at most. If the feature needs more, split it into parts in the same file (`parts` in place of `steps`), with about 12 steps at most in each.
  - Start a new part where something new starts the code: the user clicks again, a job runs, an event arrives. Do not cut in the middle of a chain of calls.
  - Put the parts in the order in which the user meets them. The diagram ends each part with a button to the next one.

## 2. Write each step

- `id`: a short string, unique in its list of steps. The first step in `steps` is the start.
- `symbol`: the name of the function as it is declared. Use `Class.method` when the name is in a class or repeats.
- `file`: relative to the repo root, with `/` separators. Never absolute, never `..`.
- `line`: the line where the function is declared (1 = first line).
- `note`: one sentence that says what this step does, in the language of the user.
- `next`: every step that this one leads to, in the order the code runs them. One entry continues the path; with several, the diagram shows each of them under this step, one after the other. When a step runs only in some cases, start its `label` with the condition, for example `when the cache is empty`, so that the user can tell it from a call that always runs. Leave `next` out at the end of a path.
  - `to`: the `id` of the target step. It can be an earlier step (a loop).
  - `call`: the call expression, copied exactly from the source of this function, for example `this.users.findByEmail(email)`. The editor marks it. Leave it out when no call in the code leads there.
  - `label`: a few words for the edge, for example `calls`, `PUT /users/:id`, `event order.paid`, `when the cache is empty`.

## 3. Save the file

1. Run `git rev-parse --path-format=absolute --git-common-dir` in the repo.
2. `<repo-name>` is the name of the parent folder of that directory. For `D:/work/shop/.git` it is `shop`. All worktrees of a repo share it. Without git, use the name of the project folder.
3. Write the file to `~/.code-flows/<repo-name>/<yyyy-mm-dd>-<slug>.json` (`~` is the home folder of the user). Create the folder if it does not exist.
4. Write the whole file in one write. The extension opens it as soon as it appears.

Never write the flow file inside the repo, and do not change any file of the repo.

## Schema (version 1)

| Field | Required | Meaning |
| --- | --- | --- |
| `version` | yes | `1` |
| `title` | yes | short name of the feature |
| `summary` | no | one or two sentences |
| `repo` | no, but write it | output of the `git rev-parse` command above |
| `commit` | no, but write it | output of `git rev-parse --short HEAD` |
| `createdAt` | yes | time now, ISO 8601 |
| `steps` | yes, or `parts` | list of `{ id, symbol, file, line, note, next? }` |
| `steps[].next` | no | list of `{ to, call?, label? }`; `to` is a step of the same list |
| `parts` | in place of `steps` | list of `{ title, summary?, steps }`, for a feature with more than about 12 steps |

Never write `steps` and `parts` both at the top level. In a part, `title` says what happens in it, and `summary` says what starts it.

## Example

```json
{
  "version": 1,
  "title": "Log in",
  "summary": "The form sends the password to the API, which checks it and starts a session.",
  "repo": "D:/work/shop/.git",
  "commit": "4f2a9c1",
  "createdAt": "2026-12-30T10:00:00Z",
  "steps": [
    {
      "id": "1",
      "symbol": "onSubmit",
      "file": "web/src/LoginForm.tsx",
      "line": 24,
      "note": "Reads the form and asks the API client to log in.",
      "next": [{ "to": "2", "call": "login(email, password)", "label": "calls" }]
    },
    {
      "id": "2",
      "symbol": "login",
      "file": "web/src/api.ts",
      "line": 12,
      "note": "Sends the credentials to the server.",
      "next": [{ "to": "3", "call": "http.post('/session', { email, password })", "label": "POST /session" }]
    },
    {
      "id": "3",
      "symbol": "SessionController.create",
      "file": "server/src/session.controller.ts",
      "line": 31,
      "note": "Checks the password and creates the session."
    }
  ]
}
```

A flow in parts has the same fields at the top, and `parts` in place of `steps`:

```json
{
  "version": 1,
  "title": "Account",
  "createdAt": "2026-12-30T10:00:00Z",
  "parts": [
    {
      "title": "Log in",
      "summary": "Starts when the user sends the form.",
      "steps": [{ "id": "1", "symbol": "onSubmit", "file": "web/src/LoginForm.tsx", "line": 24, "note": "Reads the form." }]
    },
    {
      "title": "Log out",
      "summary": "Starts when the user clicks Log out.",
      "steps": [{ "id": "1", "symbol": "logout", "file": "web/src/api.ts", "line": 40, "note": "Ends the session." }]
    }
  ]
}
```

## 4. Answer

After you write the file, answer in the language of the user with the flow as short text: one line per step with the symbol and `file:line`, under the title of its part if there are parts, and the path of the flow file.
