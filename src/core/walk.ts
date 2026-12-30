import { stepOrder } from './layout';
import type { Flow } from './types';

export interface Position {
  current: string;
  /** Steps the user came from, oldest first. */
  history: string[];
}

/** Index of the part that holds the step. */
export const partOf = (flow: Flow, id: string): number => flow.parts.findIndex((p) => p.steps.some((s) => s.id === id));

const order = (flow: Flow): string[] => flow.parts.flatMap((p) => stepOrder(p.steps));

export function goTo(position: Position, id: string): Position {
  if (id === position.current) return position;
  return { current: id, history: [...position.history, position.current].slice(-200) };
}

/** The step below in the diagram, then the next part, so that a walk with one key misses no step. */
export function next(flow: Flow, position: Position): Position {
  const all = order(flow);
  const to = all[all.indexOf(position.current) + 1];
  return to === undefined ? position : goTo(position, to);
}

export function previous(flow: Flow, position: Position): Position {
  const history = [...position.history];
  const back = history.pop();
  if (back !== undefined) return { current: back, history };
  const all = order(flow);
  const above = all[all.indexOf(position.current) - 1];
  return above === undefined ? position : { current: above, history };
}
