// Bundles src/main.ts -> dist/kbd-claude.user.js (+ dist/kbd-claude.meta.js for update checks).
// KBD_UPDATE_BASE (e.g. https://raw.githubusercontent.com/ksn0ky/kbd-claude/main/dist) turns on @updateURL / @downloadURL;
// without it the header carries no update URLs. The default lives in package.json ("build" script).
import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(fileURLToPath(import.meta.url));
const dist = join(root, 'dist');
await mkdir(dist, { recursive: true });

// Monotonic version so Userscripts' update check (newer @version wins) always sees a fresh build.
const d = new Date();
const p = (n) => String(n).padStart(2, '0');
const version = `0.1.${d.getUTCFullYear() % 100}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}`;

const base = (process.env.KBD_UPDATE_BASE || '').replace(/\/+$/, '');
const lines = [
  '// ==UserScript==',
  '// @name         kbd-claude',
  '// @namespace    https://github.com/ksn0ky/kbd-claude',
  `// @version      ${version}`,
  '// @description  Vim-style keyboard control and touch fixes for claude.ai/code on iOS Safari (Userscripts app).',
  '// @description:ja  claude.ai/code を外付けキーボードだけで操作する（Vim 風キー）。タッチ操作の補正付き。',
  '// @author       ksn0ky',
  '// @license      Apache-2.0',
  '// @match        https://claude.ai/*',
  '// @run-at       document-start',
  '// @inject-into  content',
  '// @grant        none',
];
if (base) {
  lines.push(`// @updateURL    ${base}/kbd-claude.meta.js`, `// @downloadURL  ${base}/kbd-claude.user.js`);
}
lines.push('// ==/UserScript==', '');
const meta = lines.join('\n');

const out = await build({
  entryPoints: [join(root, 'src/main.ts')],
  bundle: true,
  write: false,
  format: 'iife',
  target: ['safari15'],
  minify: false,
  legalComments: 'none',
  define: { __VERSION__: JSON.stringify(version) },
  logLevel: 'warning',
});
const js = meta + '\n' + out.outputFiles[0].text;
await writeFile(join(dist, 'kbd-claude.user.js'), js);
await writeFile(join(dist, 'kbd-claude.meta.js'), meta);
console.log(`userscript ${version}: ${js.length} bytes -> ${join(dist, 'kbd-claude.user.js')}${base ? ` (updates from ${base})` : ' (no update URLs)'}`);
