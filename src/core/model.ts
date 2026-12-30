import type { Row } from './layout';
import type { StepStatus } from './types';

export interface ListItem {
  id: string;
  title: string;
  date: string;
  parts: number;
  steps: number;
  pinned: boolean;
  active: boolean;
  error?: string;
}

export interface StepView {
  number: number;
  symbol: string;
  file: string;
  line: number;
  status: StepStatus;
  note: string;
  /** `call` texts that were not found in the function. */
  lostCalls: string[];
  candidates: { file: string; line: number }[];
}

export interface PartView {
  title: string;
  summary?: string;
  /** Id of its first step. */
  first: string;
  steps: number;
}

export type ViewModel =
  | { kind: 'list'; flows: ListItem[]; hasFolder: boolean }
  | {
      kind: 'flow';
      id: string;
      title: string;
      summary?: string;
      pinned: boolean;
      current: string;
      parts: PartView[];
      /** Index of the open part; `rows` and `steps` belong to it. */
      part: number;
      rows: Row[];
      steps: Record<string, StepView>;
    };

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The small text under a title in the list. */
export const listMeta = ({ date, parts, steps }: Pick<ListItem, 'date' | 'parts' | 'steps'>): string =>
  [date, ...(parts > 1 ? [count(parts, 'part')] : []), count(steps, 'step')].join(' · ');
