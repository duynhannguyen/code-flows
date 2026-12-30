import type { State } from './state';

const DAY = 86_400_000;

/** Names of the unpinned flows not used for `days`. A flow never seen before stays. */
export function expired(names: string[], state: State, days: number, now: number): string[] {
  if (days <= 0) return [];
  return names.filter((name) => {
    const entry = state.flows[name];
    if (!entry || entry.pinned) return false;
    const used = Math.max(...[entry.firstSeen, entry.lastOpened].map((d) => Date.parse(d ?? '') || 0));
    return used > 0 && now - used > days * DAY;
  });
}
