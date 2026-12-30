import { describe, expect, it } from 'vitest';
import { layout, stepOrder } from '../src/core/layout';
import type { Step } from '../src/core/types';

const step = (id: string, ...to: string[]): Step => ({
  id, symbol: id, file: 'a.ts', line: 1, note: 'n', next: to.map((t) => ({ to: t, label: `${id}>${t}` })),
});
const shape = (steps: Step[]) =>
  layout(steps).map((r) =>
    r.kind === 'step' ? `${'  '.repeat(r.depth)}${r.id}` : `${'  '.repeat(r.depth)}${r.back ? '↺' : '→'}${r.to}`,
  );

describe('layout', () => {
  it('runs straight down while each step leads to one other', () => {
    expect(shape([step('1', '2'), step('2', '3'), step('3')])).toEqual(['1', '2', '3']);
  });

  it('indents all calls of one step, in the order of the calls', () => {
    expect(shape([step('4', '5', '6'), step('5'), step('6')])).toEqual(['4', '  5', '  6']);
  });

  it('finishes what one call leads to before the next call', () => {
    expect(shape([step('1', '2', '4'), step('2', '3'), step('3'), step('4', '5'), step('5')])).toEqual([
      '1', '  2', '  3', '  4', '  5',
    ]);
  });

  it('shows a loop as a link back', () => {
    expect(shape([step('1', '2'), step('2', '3'), step('3', '1')])).toEqual(['1', '2', '3', '  ↺1']);
  });

  it('keeps a link next to the step it leaves', () => {
    expect(shape([step('1', '2'), step('2', '3', '1'), step('3', '4'), step('4')])).toEqual(['1', '2', '  ↺1', '3', '4']);
  });

  it('does not let one call take a step that its caller calls too', () => {
    expect(shape([step('1', '2', '3'), step('2', '3'), step('3')])).toEqual(['1', '  2', '    →3', '  3']);
  });

  it('keeps unreachable steps, marked', () => {
    const rows = layout([step('1'), step('2', '3'), step('3')]);
    expect(rows.map((r) => r.kind === 'step' && [r.id, r.unlinked ?? false])).toEqual([
      ['1', false], ['2', true], ['3', false],
    ]);
  });

  it('gives each step the label of the edge that leads to it', () => {
    const rows = layout([step('1', '2'), step('2')]);
    expect(rows[1]).toMatchObject({ from: '1', label: '1>2' });
  });

  it('orders the steps as they are drawn, whatever their place in the file', () => {
    expect(stepOrder([step('a', 'c', 'b'), step('b'), step('c', 'd'), step('d')])).toEqual(['a', 'c', 'd', 'b']);
  });
});
