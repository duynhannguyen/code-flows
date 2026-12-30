import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { expired } from '../src/core/retention';
import { mergeState, parseState, readState, updateState, type State } from '../src/core/state';

const disk: State = {
  version: 1,
  flows: { 'a.json': { pinned: true, firstSeen: '2026-01-02', lastOpened: '2026-02-01', steps: { '1': { of: 'f#s', hash: 'old' } } } },
};

describe('state merge', () => {
  it('keeps what another window wrote', () => {
    const merged = mergeState(disk, {
      flows: {
        'a.json': { firstSeen: '2026-03-01', lastOpened: '2026-01-01', steps: { '1': { of: 'f#s', hash: 'new' }, '2': { of: 'g#t', hash: 'x' } } },
        'b.json': { firstSeen: '2026-03-01' },
      },
    });
    expect(merged.flows['a.json']).toEqual({
      pinned: true, firstSeen: '2026-01-02', lastOpened: '2026-02-01',
      steps: { '1': { of: 'f#s', hash: 'old' }, '2': { of: 'g#t', hash: 'x' } },
    });
    expect(Object.keys(merged.flows)).toEqual(['a.json', 'b.json']);
  });

  it('replaces a baseline on request or when the step changed', () => {
    const forced = mergeState(disk, { flows: { 'a.json': { steps: { '1': { of: 'f#s', hash: 'new', replace: true } } } } });
    expect(forced.flows['a.json']!.steps!['1']).toEqual({ of: 'f#s', hash: 'new' });
    const rewritten = mergeState(disk, { flows: { 'a.json': { pinned: false, steps: { '1': { of: 'h#u', hash: 'new' } } } } });
    expect(rewritten.flows['a.json']).toMatchObject({ pinned: false, steps: { '1': { of: 'h#u', hash: 'new' } } });
    expect(mergeState(disk, { remove: ['a.json'] }).flows).toEqual({});
  });

  it('writes atomically, one write after another, and survives a damaged file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'code-flows-state-'));
    await Promise.all(['a', 'b', 'c'].map((name) => updateState(dir, { flows: { [name]: { pinned: true } } })));
    expect(Object.keys((await readState(dir)).flows).sort()).toEqual(['a', 'b', 'c']);
    expect(await readdir(dir)).toEqual(['.state.json']);
    expect(parseState('{"flows":')).toEqual({ version: 1, flows: {} });
    await rm(dir, { recursive: true, force: true });
  });
});

describe('retention', () => {
  const now = Date.parse('2026-12-30T00:00:00Z');
  const state: State = {
    version: 1,
    flows: {
      old: { firstSeen: '2026-01-01T00:00:00Z' },
      pinned: { pinned: true, firstSeen: '2026-01-01T00:00:00Z' },
      used: { firstSeen: '2026-01-01T00:00:00Z', lastOpened: '2026-12-20T00:00:00Z' },
      fresh: { firstSeen: '2026-12-29T00:00:00Z' },
    },
  };
  const names = ['old', 'pinned', 'used', 'fresh', 'unseen'];

  it('picks unpinned flows not used for the given days', () => {
    expect(expired(names, state, 30, now)).toEqual(['old']);
    expect(expired(names, state, 5, now)).toEqual(['old', 'used']);
    expect(expired(names, state, 0, now)).toEqual([]);
  });
});
