import { describe, expect, it } from 'vitest';
import { hashCode } from '../src/core/hash';

describe('hashCode', () => {
  const code = 'const save = async () => {\n  return put(a, b);\n};';

  it('ignores CRLF, indentation and re-wrapping', () => {
    expect(hashCode(code.replace(/\n/g, '\r\n'))).toBe(hashCode(code));
    expect(hashCode('const save = async () => {\n\t\treturn put(\n a,\n b\n );\n\n};')).toBe(hashCode(code));
  });

  it('sees a real change', () => {
    expect(hashCode(code.replace('a, b', 'a, c'))).not.toBe(hashCode(code));
    expect(hashCode(code.replace('return put', 'returnput'))).not.toBe(hashCode(code));
  });
});
