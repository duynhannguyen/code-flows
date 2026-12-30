import { describe, expect, it } from 'vitest';
import { chooseSymbol, cleanName, findNameLine, type SymbolNode } from '../src/core/symbols';

const node = (name: string, start: number, end: number, children: SymbolNode[] = []): SymbolNode => ({
  name, start, end, nameLine: start, children,
});
const pick = (roots: SymbolNode[], symbol: string, line: number) => chooseSymbol(roots, symbol, line)?.start;

describe('chooseSymbol', () => {
  const twins = [node('save', 10, 20), node('save', 50, 60)];

  it('takes the duplicate that contains the line, else the nearest', () => {
    expect(pick(twins, 'save', 55)).toBe(50);
    expect(pick(twins, 'save', 25)).toBe(10);
    expect(pick(twins, 'save', 45)).toBe(50);
    expect(pick([node('save', 0, 100, [node('save', 30, 40)])], 'save', 35)).toBe(30);
    expect(pick(twins, 'load', 1)).toBeUndefined();
  });

  it('prefers the ancestors that match a qualified name', () => {
    const roots = [node('A', 0, 9, [node('post', 2, 4)]), node('B', 10, 19, [node('post', 12, 14)])];
    expect(pick(roots, 'B.post', 3)).toBe(12);
    expect(pick(roots, 'A.post', 99)).toBe(2);
    expect(pick([node('B.post', 5, 6), ...roots], 'B.post', 5)).toBe(5);
    expect(pick(roots, 'C.post', 12)).toBe(12);
  });

  it('reads decorated names', () => {
    expect(cleanName('save() callback')).toEqual(['save']);
    expect(cleanName('useCallback() callback')).toEqual(['useCallback']);
    expect(cleanName('(*Server).Start')).toEqual(['Server', 'Start']);
    expect(cleanName('post(Request, Map<a, b>)')).toEqual(['post']);
    expect(cleanName("'save'")).toEqual(['save']);
    const roots = [node('Story', 0, 90, [node('save() callback', 40, 50)])];
    expect(pick(roots, 'Story.save', 1)).toBe(40);
  });

  it('finds the nearest line with the name as a whole word', () => {
    expect(findNameLine(['save()', 'autosave()', '', 'x = save'], 'A.save', 2)).toBe(3);
    expect(findNameLine(['autosave()'], 'save', 0)).toBeUndefined();
  });
});
