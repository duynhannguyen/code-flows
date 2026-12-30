import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface StepBaseline {
  /** `file#symbol` of the step this belongs to; a rewritten flow file makes the entry stale. */
  of: string;
  hash?: string;
  /** A new file the user accepted for this step. */
  moved?: string;
  /** 0-based line of the accepted place. */
  movedLine?: number;
}

export interface FlowState {
  pinned?: boolean;
  firstSeen?: string;
  lastOpened?: string;
  steps?: Record<string, StepBaseline>;
}

export interface State {
  version: 1;
  flows: Record<string, FlowState>;
}

export interface Patch {
  flows?: Record<string, Omit<FlowState, 'steps'> & { steps?: Record<string, StepBaseline & { replace?: boolean }> }>;
  remove?: string[];
}

export const STATE_FILE = '.state.json';

export function parseState(json: string): State {
  try {
    const value = JSON.parse(json) as State;
    if (value?.version === 1 && typeof value.flows === 'object' && value.flows) return value;
  } catch {
    // Only the extension writes this file: a damaged one starts again empty.
  }
  return { version: 1, flows: {} };
}

const pick = (a: string | undefined, b: string | undefined, first: boolean): string | undefined =>
  a && b ? ((a < b) === first ? a : b) : (a ?? b);

/** Applies what this window learned on top of what is on disk, which another window may have written. */
export function mergeState(disk: State, patch: Patch): State {
  const flows = { ...disk.flows };
  for (const name of patch.remove ?? []) delete flows[name];
  for (const [name, change] of Object.entries(patch.flows ?? {})) {
    const old = flows[name] ?? {};
    const steps = { ...old.steps };
    for (const [id, { replace, ...entry }] of Object.entries(change.steps ?? {})) {
      const kept = steps[id];
      // The first baseline wins, unless the user asked for a new one.
      steps[id] = !replace && kept?.of === entry.of ? { ...entry, ...kept } : entry;
    }
    flows[name] = {
      pinned: change.pinned ?? old.pinned,
      firstSeen: pick(old.firstSeen, change.firstSeen, true),
      lastOpened: pick(old.lastOpened, change.lastOpened, false),
      steps,
    };
  }
  return { version: 1, flows };
}

export async function readState(dir: string): Promise<State> {
  return parseState(await readFile(join(dir, STATE_FILE), 'utf8').catch(() => ''));
}

const queues = new Map<string, Promise<unknown>>();

/** Re-read, merge, then write through a temp file. Writes of this window run one after another. */
export function updateState(dir: string, patch: Patch): Promise<State> {
  const run = async (): Promise<State> => {
    const state = mergeState(await readState(dir), patch);
    await mkdir(dir, { recursive: true });
    const target = join(dir, STATE_FILE);
    const temp = `${target}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify(state, null, 2));
    for (let attempt = 1; ; attempt++) {
      try {
        await rename(temp, target);
        return state;
      } catch (error) {
        // Windows refuses the rename while another process holds the target open.
        if (attempt === 5) {
          await rm(temp, { force: true });
          throw error;
        }
        await new Promise((done) => setTimeout(done, 50 * attempt));
      }
    }
  };
  const queued = (queues.get(dir) ?? Promise.resolve()).then(run, run);
  queues.set(dir, queued);
  return queued;
}
