import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadFlows } from '../src/core/flows';
import { parseMessage } from '../src/core/messages';
import { listMeta } from '../src/core/model';

const flow = (repo?: string) =>
  JSON.stringify({ version: 1, title: 't', createdAt: 'x', repo, steps: [{ id: '1', symbol: 's', file: 'a', line: 1, note: 'n' }] });

describe('loadFlows', () => {
  it('lists broken files as errors and hides flows of another repo', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'code-flows-load-'));
    await writeFile(join(dir, 'good.json'), flow('d:\\r\\.git'));
    await writeFile(join(dir, 'other.json'), flow('D:/other/r/.git'));
    await writeFile(join(dir, 'broken.json'), '{');
    await writeFile(join(dir, '.state.json'), '{}');
    const files = await loadFlows(dir, 'D:/r/.git', 1);
    expect(files.map((f) => [f.name, f.ok]).sort()).toEqual([['broken.json', false], ['good.json', true]]);
    await rm(dir, { recursive: true, force: true });
  });

  it('reads a half-written file again', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'code-flows-load-'));
    await writeFile(join(dir, 'slow.json'), '{');
    setTimeout(() => void writeFile(join(dir, 'slow.json'), flow()), 30);
    expect((await loadFlows(dir, undefined, 200))[0]).toMatchObject({ ok: true });
    await rm(dir, { recursive: true, force: true });
  });
});

describe('webview messages', () => {
  it('accepts only known shapes', () => {
    expect(parseMessage({ type: 'open', id: 'x', extra: 1 })).toEqual({ type: 'open', id: 'x' });
    expect(parseMessage({ type: 'accept', step: '1', index: 0 })).toEqual({ type: 'accept', step: '1', index: 0 });
    for (const bad of [null, 'x', {}, { type: 'open' }, { type: 'select', step: 1 }, { type: 'accept', step: '1' }, { type: 'eval' }]) {
      expect(parseMessage(bad)).toBeUndefined();
    }
  });
});

describe('list text', () => {
  it('names the parts only when there are several', () => {
    expect(listMeta({ date: '2026-12-30', parts: 1, steps: 1 })).toBe('2026-12-30 · 1 step');
    expect(listMeta({ date: '2026-12-30', parts: 3, steps: 31 })).toBe('2026-12-30 · 3 parts · 31 steps');
  });
});
