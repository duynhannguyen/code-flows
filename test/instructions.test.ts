import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseFlow } from '../src/core/flow';

const read = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');

describe('agent instructions', () => {
  const plain = read('skills/flow-instructions.md');

  it('are the same for Claude Code and for other agents', () => {
    expect(read('skills/flow/SKILL.md').replace(/^---\n.*?\n---\n\n/s, '')).toBe(plain);
  });

  it('show examples that are valid flows, one of them in parts', () => {
    const results = [...plain.matchAll(/```json\n(.*?)\n```/gs)].map((m) => parseFlow(m[1]!));
    expect(results.map((r) => r.ok && r.flow.parts.length)).toEqual([1, 2]);
  });

  it('come with a valid example file', () => {
    expect(parseFlow(read('examples/checkout.json'))).toMatchObject({ ok: true });
  });
});
