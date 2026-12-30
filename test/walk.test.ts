import { describe, expect, it } from 'vitest';
import { goTo, next, partOf, previous, type Position } from '../src/core/walk';
import type { Flow } from '../src/core/types';

const step = (id: string, ...to: string[]) => ({ id, symbol: id, file: 'a', line: 1, note: 'n', next: to.map((t) => ({ to: t })) });
const flow: Flow = { version: 1, title: 't', createdAt: 'x', parts: [{ title: 'a', steps: [step('1', '2', '4'), step('2', '3'), step('3', '1'), step('4')] }] };
const two: Flow = { ...flow, parts: [...flow.parts, { title: 'b', steps: [step('5', '6'), step('6')] }] };

describe('walk', () => {
  it('visits every step once, then stays at the last', () => {
    let at: Position = { current: '1', history: [] };
    const seen = [at.current];
    for (let i = 0; i < 3; i++) seen.push((at = next(flow, at)).current);
    expect(seen).toEqual(['1', '2', '3', '4']);
    expect(next(flow, at)).toBe(at);
  });

  it('returns the way it came', () => {
    let at = goTo(next(flow, { current: '1', history: [] }), '4');
    expect((at = previous(flow, at)).current).toBe('2');
    expect((at = previous(flow, at)).current).toBe('1');
    expect(previous(flow, at)).toBe(at);
  });

  it('goes to the step before without a history', () => {
    expect(previous(flow, { current: '4', history: [] }).current).toBe('3');
  });

  it('goes from the end of a part to the start of the next, and back', () => {
    const at = next(two, { current: '4', history: [] });
    expect(at.current).toBe('5');
    expect(previous(two, at).current).toBe('4');
    expect(previous(two, { current: '5', history: [] }).current).toBe('4');
  });

  it('knows the part of a step', () => {
    expect(['1', '4', '5', '6'].map((id) => partOf(two, id))).toEqual([0, 0, 1, 1]);
  });
});
