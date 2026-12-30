import { createHash } from 'node:crypto';

/** Whitespace next to punctuation is dropped, so that re-wrapping a line is not a change. */
export function normalizeCode(code: string): string {
  return code
    .replace(/\s+/g, ' ')
    .replace(/ (?![\w$])|(?<![\w$]) /g, '')
    .trim();
}

export const hashCode = (code: string): string => createHash('sha256').update(normalizeCode(code)).digest('hex');
