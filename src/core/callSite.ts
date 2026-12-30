/** The text without whitespace and trailing commas, with the source offset of each kept character. */
function squeeze(text: string): { text: string; offsets: number[] } {
  const offsets: number[] = [];
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (/\s/.test(char)) continue;
    if (/[)\]}]/.test(char) && out.endsWith(',')) {
      out = out.slice(0, -1);
      offsets.pop();
    }
    out += char;
    offsets.push(i);
  }
  return { text: out, offsets };
}

const isWord = (char: string | undefined): boolean => !!char && /[\w$]/.test(char);

/** Offsets of the first place in `body` that reads as `call`, ignoring layout. */
export function findCall(body: string, call: string): { start: number; end: number } | undefined {
  const source = squeeze(body);
  const wanted = squeeze(call).text;
  if (!wanted) return undefined;
  for (let at = source.text.indexOf(wanted); at >= 0; at = source.text.indexOf(wanted, at + 1)) {
    const start = source.offsets[at]!;
    const end = source.offsets[at + wanted.length - 1]! + 1;
    // `save(` must not match inside `autosave(`.
    if (isWord(wanted[0]) && isWord(body[start - 1])) continue;
    if (isWord(wanted.at(-1)) && isWord(body[end])) continue;
    return { start, end };
  }
  return undefined;
}
