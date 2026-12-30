import { describe, expect, it } from 'vitest';
import { parseFlow } from '../src/core/flow';

const step = (over: object = {}) => ({ id: '1', symbol: 'save', file: 'src/a.ts', line: 3, note: 'n', ...over });
const flow = (over: object = {}) => ({ version: 1, title: 't', createdAt: '2026-12-30T10:00:00Z', steps: [step()], ...over });
const error = (value: unknown) => {
  const result = parseFlow(JSON.stringify(value));
  return result.ok ? undefined : result.error;
};

describe('parseFlow', () => {
  it('accepts a valid flow, with a BOM too', () => {
    const result = parseFlow(`\uFEFF${JSON.stringify(flow())}`);
    expect(result.ok && result.flow.parts[0]!.steps[0]).toMatchObject({ id: '1', next: [] });
  });

  it('says which step and which field is wrong', () => {
    expect(error(flow({ version: 2 }))).toBe('"version" must be 1');
    expect(error(flow({ title: '' }))).toBe('the flow: "title" must be a non-empty string');
    expect(error(flow({ steps: [] }))).toBe('"steps" must be a non-empty list');
    expect(error(flow({ steps: [step({ note: 1 })] }))).toBe('step "1": "note" must be a non-empty string');
    expect(error(flow({ steps: [step({ line: 0 })] }))).toBe('step "1": "line" must be a whole number, 1 or more');
    expect(error(flow({ steps: [step({ id: 1 })] }))).toBe('step 1: "id" must be a non-empty string');
    expect(error(flow({ steps: [step(), step()] }))).toBe('step "1": this id is used twice');
    expect(error(flow({ steps: [step({ next: [{ to: '9' }] })] }))).toBe('step "1": "next" points to "9", which is not a step');
    expect(error(flow({ steps: [step({ next: [{}] })] }))).toBe('step "1", next 1: "to" must be a non-empty string');
    expect(parseFlow('{"version":1,')).toMatchObject({ ok: false, error: expect.stringContaining('not valid JSON') });
  });

  it('rejects paths that leave the repo', () => {
    for (const file of ['/etc/passwd', 'C:/x.ts', 'c:\\x.ts', '\\\\host\\x', '../x.ts', 'src/../../x.ts', 'src\\..\\..\\x', '.. /x', '.']) {
      expect(error(flow({ steps: [step({ file })] })), file).toContain('must be a path inside the repo');
    }
    const result = parseFlow(JSON.stringify(flow({ steps: [step({ file: './src\\a..b.ts' })] })));
    expect(result.ok && result.flow.parts[0]!.steps[0]!.file).toBe('src/a..b.ts');
  });

  it('reads a flow without parts as one part', () => {
    const result = parseFlow(JSON.stringify(flow()));
    expect(result.ok && result.flow.parts.map((p) => [p.title, p.steps.map((s) => s.id)])).toEqual([['t', ['1']]]);
  });

  it('keeps the steps of the parts apart when they use the same ids', () => {
    const steps = [step({ next: [{ to: '2' }] }), step({ id: '2' })];
    const result = parseFlow(JSON.stringify(flow({ steps: undefined, parts: [{ title: 'Open', summary: 's', steps }, { title: 'Save', steps }] })));
    expect(result.ok && result.flow.parts.map((p) => [p.title, p.summary, p.steps.map((s) => [s.id, s.next.map((e) => e.to)])])).toEqual([
      ['Open', 's', [['1.1', ['1.2']], ['1.2', []]]],
      ['Save', undefined, [['2.1', ['2.2']], ['2.2', []]]],
    ]);
  });

  it('says which part is wrong', () => {
    const parts = (...second: object[]) => flow({ steps: undefined, parts: [{ title: 'Open', steps: [step()] }, ...second] });
    expect(error(flow({ parts: [] }))).toBe('use "steps" or "parts", not both');
    expect(error(flow({ steps: undefined, parts: [] }))).toBe('"parts" must be a non-empty list');
    expect(error(parts({ steps: [step()] }))).toBe('part 2: "title" must be a non-empty string');
    expect(error(parts({ title: 'Save' }))).toBe('part 2: "steps" must be a non-empty list');
    expect(error(parts({ title: 'Save', steps: [step({ line: 0 })] }))).toBe('part 2, step "1": "line" must be a whole number, 1 or more');
    expect(error(parts({ title: 'Save', steps: [step({ next: [{ to: '9' }] })] }))).toBe('part 2, step "1": "next" points to "9", which is not a step of this part');
  });
});
