export interface Edge {
  to: string;
  call?: string;
  label?: string;
}

export interface Step {
  id: string;
  symbol: string;
  /** Relative to the repo root, `/` separators. */
  file: string;
  /** 1-based hint. */
  line: number;
  note: string;
  next: Edge[];
}

export interface Part {
  title: string;
  summary?: string;
  steps: Step[];
}

export interface Flow {
  version: 1;
  title: string;
  summary?: string;
  repo?: string;
  commit?: string;
  createdAt: string;
  /** At least one. Step ids are unique in the whole flow. */
  parts: Part[];
}

export type StepStatus = 'loading' | 'ok' | 'changed' | 'missing' | 'approximate';
