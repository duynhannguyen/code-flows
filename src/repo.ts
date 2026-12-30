import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import * as vscode from 'vscode';
import { repoName } from './core/paths';

export interface Repo {
  /** Flow files are relative to this: the worktree of the folder, or the folder itself without git. */
  root: string;
  commonDir?: string;
  /** Storage folder of this repo. */
  dir: string;
}

export function storageRoot(): string {
  const set = vscode.workspace.getConfiguration('codeFlows').get<string>('storagePath', '').trim();
  return set ? resolve(homedir(), set.replace(/^~(?=$|[\\/])/, homedir())) : join(homedir(), '.code-flows');
}

function git(cwd: string): Promise<string[] | undefined> {
  const args = ['rev-parse', '--path-format=absolute', '--git-common-dir', '--show-toplevel'];
  return new Promise((done) =>
    execFile('git', args, { cwd, windowsHide: true }, (error, out) => done(error ? undefined : out.trim().split(/\r?\n/))),
  );
}

export async function findRepos(folders: readonly vscode.WorkspaceFolder[]): Promise<Repo[]> {
  return Promise.all(
    folders
      .filter((folder) => folder.uri.scheme === 'file')
      .map(async (folder) => {
        const path = folder.uri.fsPath;
        const [commonDir, top] = (await git(path)) ?? [];
        return { root: top ?? path, commonDir, dir: join(storageRoot(), repoName(commonDir, path)) };
      }),
  );
}
