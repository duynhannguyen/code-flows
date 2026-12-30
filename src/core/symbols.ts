/** Lines are 0-based. */
export interface SymbolNode {
  name: string;
  start: number;
  end: number;
  nameLine: number;
  children: SymbolNode[];
}

/** `LoginController.post`, `Server::start` or `User#save` as parts. */
export const symbolParts = (symbol: string): string[] => symbol.split(/\.|::|#/).filter(Boolean);

/** Strips what language servers add to a name: ` callback`, a signature, type parameters, a Go receiver. */
export function cleanName(raw: string): string[] {
  let name = raw.trim().replace(/ callback$/, '');
  name = name.replace(/^\(\*?([\w$]+)[^)]*\)\s*\.?\s*/, '$1.');
  name = name.replace(/\(.*$/s, '').replace(/<.*>$/s, '').replace(/^(['"])(.*)\1$/, '$2').trim();
  return symbolParts(name);
}

interface Candidate<T> {
  node: T;
  ancestors: string[];
}

function collect<T extends SymbolNode>(nodes: T[], wanted: string, ancestors: string[], out: Candidate<T>[]): void {
  for (const node of nodes) {
    const parts = cleanName(node.name);
    if (parts.at(-1) === wanted) out.push({ node, ancestors: [...ancestors, ...parts.slice(0, -1)] });
    collect(node.children as T[], wanted, [...ancestors, ...parts], out);
  }
}

/** True when every qualifier appears in the ancestors, in order. */
function under(ancestors: string[], qualifiers: string[]): boolean {
  let at = 0;
  for (const name of ancestors) if (name === qualifiers[at]) at++;
  return at === qualifiers.length;
}

/** The symbol a step means. `line` is the 0-based hint. */
export function chooseSymbol<T extends SymbolNode>(roots: T[], symbol: string, line: number): T | undefined {
  const qualifiers = symbolParts(symbol);
  const wanted = qualifiers.pop();
  if (!wanted) return undefined;
  const found: Candidate<T>[] = [];
  collect(roots, wanted, [], found);
  const qualified = found.filter((c) => under(c.ancestors, qualifiers));
  const pool = (qualified.length ? qualified : found).map((c) => c.node);

  const containing = pool.filter((n) => n.start <= line && line <= n.end);
  if (containing.length) return containing.sort((a, b) => a.end - a.start - (b.end - b.start))[0];
  return pool.sort((a, b) => Math.abs(a.nameLine - line) - Math.abs(b.nameLine - line))[0];
}

/** For files without symbols: the line nearest `line` that has the name as a whole word. */
export function findNameLine(lines: string[], symbol: string, line: number): number | undefined {
  const name = symbolParts(symbol).at(-1);
  if (!name) return undefined;
  const word = new RegExp(`(?<![\\w$])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w$])`);
  let best: number | undefined;
  lines.forEach((text, i) => {
    if (word.test(text) && (best === undefined || Math.abs(i - line) < Math.abs(best - line))) best = i;
  });
  return best;
}
