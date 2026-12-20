// Finds Playwright: a normal install first, then the globally pre-installed copy. Never run `playwright install`.
import { createRequire } from 'node:module';

export function loadPlaywright() {
  const require = createRequire(import.meta.url);
  for (const id of ['playwright', '/opt/node22/lib/node_modules/playwright']) {
    try { return require(id); } catch { /* next */ }
  }
  throw new Error('playwright not found; install it (npm i -D playwright) or set NODE_PATH to a global install. Browsers must already be present.');
}
