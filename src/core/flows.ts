import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { parseFlow, type ParseResult } from './flow';
import { samePath } from './paths';

export type FlowFile = { path: string; name: string; modified: number } & ParseResult;

async function readFlow(path: string): Promise<ParseResult> {
  try {
    return parseFlow(await readFile(path, 'utf8'));
  } catch (error) {
    return { ok: false, error: `cannot read the file: ${(error as Error).message}` };
  }
}

/** The flow files of one repo. A broken one is an entry with its message, never a failure of the list. */
export async function loadFlows(dir: string, commonDir: string | undefined, retryMs = 300): Promise<FlowFile[]> {
  const names = (await readdir(dir).catch(() => [] as string[])).filter(
    (name) => name.endsWith('.json') && !name.startsWith('.'),
  );
  const files = await Promise.all(
    names.map(async (name): Promise<FlowFile | undefined> => {
      const path = join(dir, name);
      let result = await readFlow(path);
      if (!result.ok) {
        // The writer may not be done yet.
        await new Promise((done) => setTimeout(done, retryMs));
        result = await readFlow(path);
      }
      const modified = await stat(path).then((s) => s.mtimeMs, () => undefined);
      if (modified === undefined) return undefined;
      const repo = result.ok ? result.flow.repo : undefined;
      if (repo && !(commonDir && samePath(repo, commonDir))) return undefined;
      return { path, name, modified, ...result };
    }),
  );
  return files.filter((file) => file !== undefined);
}
