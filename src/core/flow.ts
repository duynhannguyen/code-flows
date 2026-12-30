import { safeRelative } from './paths';
import type { Edge, Flow, Part, Step } from './types';

export type ParseResult = { ok: true; flow: Flow } | { ok: false; error: string };

class Invalid extends Error {}

type Obj = Record<string, unknown>;

function object(value: unknown, where: string): Obj {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Invalid(`${where} must be an object`);
  return value as Obj;
}

function text(source: Obj, field: string, where: string): string {
  const value = source[field];
  if (typeof value !== 'string' || !value.trim()) throw new Invalid(`${where}: "${field}" must be a non-empty string`);
  return value;
}

function optionalText(source: Obj, field: string, where: string): string | undefined {
  const value = source[field];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') throw new Invalid(`${where}: "${field}" must be a string`);
  return value;
}

function edge(value: unknown, where: string): Edge {
  const source = object(value, where);
  return {
    to: text(source, 'to', where),
    call: optionalText(source, 'call', where),
    label: optionalText(source, 'label', where),
  };
}

function step(value: unknown, index: number, part: string): Step {
  const source = object(value, `${part}step ${index + 1}`);
  const id = text(source, 'id', `${part}step ${index + 1}`);
  const where = `${part}step "${id}"`;
  const file = safeRelative(text(source, 'file', where));
  if (!file) throw new Invalid(`${where}: "file" must be a path inside the repo, relative to its root`);
  const line = source.line;
  if (typeof line !== 'number' || !Number.isInteger(line) || line < 1) {
    throw new Invalid(`${where}: "line" must be a whole number, 1 or more`);
  }
  const next = source.next ?? [];
  if (!Array.isArray(next)) throw new Invalid(`${where}: "next" must be a list`);
  return {
    id,
    symbol: text(source, 'symbol', where),
    file,
    line,
    note: text(source, 'note', where),
    next: next.map((item, i) => edge(item, `${where}, next ${i + 1}`)),
  };
}

/** `part` goes in front of the messages; empty when the flow has no parts. */
function stepList(value: unknown, part = ''): Step[] {
  if (!Array.isArray(value) || !value.length) throw new Invalid(`${part && part.replace(', ', ': ')}"steps" must be a non-empty list`);
  const steps = value.map((item, i) => step(item, i, part));
  const ids = new Set<string>();
  for (const { id } of steps) {
    if (ids.has(id)) throw new Invalid(`${part}step "${id}": this id is used twice`);
    ids.add(id);
  }
  for (const { id, next } of steps) {
    const unknown = next.find((e) => !ids.has(e.to));
    if (unknown) {
      throw new Invalid(`${part}step "${id}": "next" points to "${unknown.to}", which is not a step${part && ' of this part'}`);
    }
  }
  return steps;
}

function part(value: unknown, index: number): Part {
  const number = index + 1;
  const where = `part ${number}`;
  const source = object(value, where);
  // Each part has its own ids in the file; the number of the part makes them unique in the flow.
  const unique = (id: string) => `${number}.${id}`;
  return {
    title: text(source, 'title', where),
    summary: optionalText(source, 'summary', where),
    steps: stepList(source.steps, `${where}, `).map((s) => ({
      ...s,
      id: unique(s.id),
      next: s.next.map((e) => ({ ...e, to: unique(e.to) })),
    })),
  };
}

function partList(source: Obj, title: string): Part[] {
  if (source.parts === undefined) return [{ title, steps: stepList(source.steps) }];
  if (source.steps !== undefined) throw new Invalid('use "steps" or "parts", not both');
  if (!Array.isArray(source.parts) || !source.parts.length) throw new Invalid('"parts" must be a non-empty list');
  return source.parts.map(part);
}

function flow(value: unknown): Flow {
  const source = object(value, 'the flow');
  if (source.version !== 1) throw new Invalid('"version" must be 1');
  const title = text(source, 'title', 'the flow');
  const createdAt = text(source, 'createdAt', 'the flow');
  return {
    version: 1,
    title,
    createdAt,
    parts: partList(source, title),
    summary: optionalText(source, 'summary', 'the flow'),
    repo: optionalText(source, 'repo', 'the flow'),
    commit: optionalText(source, 'commit', 'the flow'),
  };
}

export function parseFlow(json: string): ParseResult {
  let value: unknown;
  try {
    value = JSON.parse(json.replace(/^\uFEFF/, ''));
  } catch (error) {
    return { ok: false, error: `not valid JSON: ${(error as Error).message}` };
  }
  try {
    return { ok: true, flow: flow(value) };
  } catch (error) {
    if (error instanceof Invalid) return { ok: false, error: error.message };
    throw error;
  }
}
