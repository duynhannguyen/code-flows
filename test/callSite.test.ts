import { describe, expect, it } from 'vitest';
import { findCall } from '../src/core/callSite';

const found = (body: string, call: string) => {
  const at = findCall(body, call);
  return at && body.slice(at.start, at.end);
};

describe('findCall', () => {
  it('matches a call that spans lines', () => {
    const body = 'async f() {\n  await put(\n    area,\n    body,\n  );\n}';
    expect(found(body, 'put(area, body)')).toBe('put(\n    area,\n    body,\n  )');
  });

  it('takes the first match and does not match inside another name', () => {
    expect(findCall('autosave(); save(); save();', 'save()')).toEqual({ start: 12, end: 18 });
    expect(found('keepAll(); this.keep (x)', 'keep')).toBe('keep');
    expect(found('autosave()', 'save()')).toBeUndefined();
    expect(found('a()', '  ')).toBeUndefined();
  });

  it('looks only inside the text it gets', () => {
    const file = 'function a() {}\nfunction b() { go(); }';
    expect(found(file.split('\n')[0]!, 'go()')).toBeUndefined();
  });
});
