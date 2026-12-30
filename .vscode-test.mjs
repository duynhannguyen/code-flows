import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { defineConfig } from '@vscode/test-cli';

// Everything the test VS Code touches lives in a fresh temp folder.
const temp = mkdtempSync(join(tmpdir(), 'cf-'));
const workspace = join(temp, 'fixture-ws');
const storage = join(temp, 'flows');
const userData = join(temp, 'user');
cpSync('integration/fixture', workspace, { recursive: true });
execFileSync('git', ['init', '-q'], { cwd: workspace });
mkdirSync(join(userData, 'User'), { recursive: true });
writeFileSync(
  join(userData, 'User', 'settings.json'),
  JSON.stringify({
    'codeFlows.storagePath': storage,
    'telemetry.telemetryLevel': 'off',
    'typescript.disableAutomaticTypeAcquisition': true,
    'update.mode': 'none',
  }),
);
process.on('exit', () => {
  try {
    rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
  } catch {
    // VS Code may still hold a file; the system cleans the temp folder.
  }
});

export default defineConfig({
  files: 'out-test/**/*.test.js',
  // Set to the folder of an installed .vsix to test the package instead of the sources.
  extensionDevelopmentPath: resolve(process.env.CODE_FLOWS_EXT_PATH ?? '.'),
  workspaceFolder: workspace,
  env: { CODE_FLOWS_STORAGE: storage },
  launchArgs: [
    `--user-data-dir=${userData}`,
    `--extensions-dir=${join(temp, 'extensions')}`,
    '--disable-extensions',
    '--disable-workspace-trust',
    '--skip-welcome',
    '--skip-release-notes',
  ],
  mocha: { ui: 'bdd', timeout: 60_000 },
});
