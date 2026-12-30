import type { Edge, Step } from './types';

export type Row =
  | { kind: 'step'; id: string; depth: number; from?: string; label?: string; unlinked?: boolean }
  /** An edge to a step that has its box elsewhere. `back` = the target is drawn higher up. */
  | { kind: 'link'; from: string; to: string; depth: number; label?: string; back: boolean };

/**
 * The steps in the order the code runs them. A step that leads to one other continues straight down;
 * when it leads to several, each goes one level deeper under it, in the order of `next`.
 */
export function layout(steps: Step[]): Row[] {
  const byId = new Map(steps.map((s) => [s.id, s]));
  const taken = new Set<string>();
  const rows: Row[] = [];

  const draw = (row: Row & { kind: 'step' }): void => {
    rows.push(row);
    const { id, depth } = row;
    // Reserve all targets first, so that what one call leads to cannot pull another out of this list.
    const boxes: Edge[] = [];
    const links: Edge[] = [];
    for (const edge of byId.get(id)!.next) {
      (taken.has(edge.to) ? links : boxes).push(edge);
      taken.add(edge.to);
    }
    // Links come before the boxes: after them they would seem to leave the last box.
    for (const { to, label } of links) rows.push({ kind: 'link', from: id, to, label, depth: depth + 1, back: false });
    for (const { to, label } of boxes) {
      draw({ kind: 'step', id: to, depth: boxes.length > 1 ? depth + 1 : depth, from: id, label });
    }
  };

  for (const { id } of steps) {
    if (taken.has(id)) continue;
    taken.add(id);
    draw({ kind: 'step', id, depth: 0, ...(rows.length ? { unlinked: true } : {}) });
  }

  const place = new Map(order(rows).map((id, i) => [id, i]));
  return rows.map((row) => (row.kind === 'link' ? { ...row, back: place.get(row.to)! <= place.get(row.from)! } : row));
}

const order = (rows: Row[]): string[] => rows.flatMap((row) => (row.kind === 'step' ? [row.id] : []));

/** Ids of all steps from top to bottom. The place in this list is the number the user sees. */
export const stepOrder = (steps: Step[]): string[] => order(layout(steps));
