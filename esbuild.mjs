import { rmSync } from 'node:fs';
import { build } from 'esbuild';

const production = process.argv.includes('--production');
if (production) rmSync('dist', { recursive: true, force: true });
const common = { bundle: true, sourcemap: !production, minify: production, logLevel: 'warning' };

await Promise.all([
  build({ ...common, entryPoints: ['src/extension.ts'], outfile: 'dist/extension.js', platform: 'node', format: 'cjs', external: ['vscode'] }),
  build({ ...common, entryPoints: ['src/webview/main.ts'], outfile: 'dist/webview.js', platform: 'browser', format: 'iife' }),
  process.argv.includes('--tests') &&
    build({ ...common, entryPoints: ['integration/*.test.ts'], outdir: 'out-test', platform: 'node', format: 'cjs', external: ['vscode'] }),
]);
