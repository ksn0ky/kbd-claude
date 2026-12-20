// The official full-screen "quiet hours" dialog (a Base UI style modal with a focus trap): button cursor, window keys, touch.
// Single view and the two-pane split view, against fixture-code.html (fx.quiet). Run: npm run build && node test/quiet.mjs
// BUILD=<path to a kbd-claude.user.js> runs the same checks against another build (the negative proof against main).
import { loadPlaywright } from './lib.mjs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const script = readFileSync(process.env.BUILD || join(here, '..', 'dist', 'kbd-claude.user.js'), 'utf8');
const html = readFileSync(join(here, 'fixture-code.html'), 'utf8');

let ok = 0, ng = 0;
const check = (cond, name, extra = '') => { if (cond) { ok++; console.log('ok  ', name); } else { ng++; console.log('FAIL', name, extra === '' ? '' : '=> ' + JSON.stringify(extra)); } };
const eq = (got, want, name) => check(JSON.stringify(got) === JSON.stringify(want), name, { got, want });

const { chromium } = loadPlaywright();
const browser = await chromium.launch();
const S = (n) => `/code/session_S0${n}`;
const PORTRAIT = { width: 430, height: 932 };
const LAND = { width: 932, height: 430 };

let context, page, errors = [];
async function newPage(opts) {
  if (context) await context.close();
  context = await browser.newContext({ viewport: PORTRAIT, ...opts });
  page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await context.route('https://claude.ai/**', (r) => (r.request().resourceType() === 'document'
    ? r.fulfill({ contentType: 'text/html', body: html }) : r.fulfill({ status: 204, body: '' })));
  await context.addInitScript({ content: script });
}
// single view: touch emulation like a phone (page.touchscreen). The split view runs in a context without hasTouch: with it the
// shell never gets its frames in headless Chromium, so its taps are CDP touch events.
await newPage({ hasTouch: true, isMobile: true });

const sleep = (ms) => page.waitForTimeout(ms);
const press = async (k, ms = 60) => { await page.keyboard.press(k); await sleep(ms); };
const waitUrl = async (pred, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { if (pred(new URL(page.url()))) return true; await sleep(100); } return false; };
const pane = (id) => page.frame({ name: `kbd-pane-${id}` });
const chipMode = (f) => f.evaluate(() => document.querySelector('[data-kbd][data-mode]')?.dataset.mode);
const waitMode = async (f, m) => { try { await f.waitForFunction((x) => document.querySelector('[data-kbd][data-mode]')?.dataset.mode === x, m, { timeout: 4000 }); return true; } catch { return false; } };
const toast = (f) => f.evaluate(() => document.querySelector('[data-kbd-toast]')?.textContent || '');
const fxLog = (f) => f.evaluate(() => window.__fx.log.map((e) => e.type));
const quietOpen = (f) => f.evaluate(() => !!document.getElementById('fx-quiet'));
const activeText = (f) => f.evaluate(() => document.activeElement?.textContent?.trim() || document.activeElement?.tagName);
const bothBooted = async () => { for (let i = 0; i < 50; i++) { let r = true; for (const id of ['a', 'b']) { const f = pane(id); try { r = r && !!f && await f.evaluate(() => !!window.__fx && !!document.querySelector('[data-kbd][data-mode]')); } catch { r = false; } } if (r) return true; await sleep(100); } return false; };
const center = async (f, sel) => {
  const r = await f.evaluate((s) => { const b = Array.from(document.querySelectorAll(s)).find((x) => x.textContent.includes('Open Claude')).getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }, 'button');
  if (f === page.mainFrame()) return r;
  const fr = await f.frameElement().then((h) => h.boundingBox());
  return { x: fr.x + r.x, y: fr.y + r.y };
};
async function startSingle(n = 1) {
  await page.setViewportSize(PORTRAIT);
  await page.goto('https://claude.ai' + S(n));
  await page.evaluate(() => { localStorage.clear(); sessionStorage.setItem('kbd-claude.stay-single', '1'); });
  await page.goto('https://claude.ai' + S(n));
  await page.waitForFunction(() => window.__fx && document.querySelector('[data-kbd][data-mode]'));
  await waitMode(page.mainFrame(), 'INS');
}
const M = () => page.mainFrame();
/** A tap. Single view: real touch emulation (page.touchscreen). Split view: a trusted mouse press (pointerdown + mousedown + click, the
 * same pointer path the panes' claim() listens on); headless Chromium closes the page when a touch lands in the shell's iframes. */
let useMouse = false;
const tap = (x, y) => (useMouse ? page.mouse.click(x, y) : page.touchscreen.tap(x, y));

/* ===== single view ===== */
await startSingle(1);
await page.evaluate(() => window.__fx.quiet());
check(await waitMode(M(), 'POP'), 'single: quiet dialog -> POP');
await sleep(400);
eq(await activeText(M()), 'Open Claude', 'single: the cursor starts on "Open Claude" (focus + outline)');
check(await page.evaluate(() => document.activeElement?.hasAttribute('data-kbd-sel')), 'single: the cursor has our outline');
await press('Enter', 150);
eq(await fxLog(M()).then((l) => l.filter((x) => x.startsWith('quiet-') && x !== 'quiet-trap')), ['quiet-open'], 'single: Enter clicks "Open Claude" (once)');
check(!(await quietOpen(M())), 'single: dialog gone after Open Claude');
check(await waitMode(M(), 'NOR') || await waitMode(M(), 'INS'), 'single: back to NOR/INS after the dialog');

await page.evaluate(() => { window.__fx.log.length = 0; window.__fx.quiet(); }); await waitMode(M(), 'POP');
await press('j'); eq(await activeText(M()), 'Adjust quiet hours', 'j moves to "Adjust quiet hours"');
await press('j'); eq(await activeText(M()), 'Open Claude', 'j wraps to the first');
await press('k'); eq(await activeText(M()), 'Adjust quiet hours', 'k wraps to the last');
await press('Tab'); eq(await activeText(M()), 'Open Claude', 'Tab = next');
await press('Shift+Tab'); eq(await activeText(M()), 'Adjust quiet hours', 'S-Tab = previous');
await press('ArrowUp'); await press('ArrowDown'); await press('Control+j'); eq(await activeText(M()), 'Open Claude', 'ArrowUp / ArrowDown / C-j move too');
await press('Control+k'); eq(await activeText(M()), 'Adjust quiet hours', 'C-k = previous');
await page.evaluate(() => { window.__fx.log.length = 0; window.__fx.quiet(); }); await waitMode(M(), 'POP');
await press('j'); await press('Enter', 100);
eq((await fxLog(M())).filter((x) => x === 'quiet-adjust' || x === 'quiet-open'), ['quiet-adjust'], 'j then Enter clicks "Adjust quiet hours" only');
check(await quietOpen(M()) && await chipMode(M()) === 'POP', 'the dialog stays and the mode stays POP');
await press('Space', 100);
eq((await fxLog(M())).filter((x) => x === 'quiet-adjust').length, 2, 'Space clicks the item under the cursor');
const before = errors.length;
await press('Escape', 150);
check((await toast(M())).includes('Enter で「Open Claude」'), 'Esc shows the hint with the primary label', await toast(M()));
check(await quietOpen(M()) && errors.length === before, 'Esc: the dialog stays, no error');
check((await fxLog(M())).filter((x) => x === 'quiet-trap').length === 0, 'our code never pulled focus out of the dialog (no focus-trap fight)', await fxLog(M()));
await press('K', 100);
const help = await page.evaluate(() => Array.from(document.querySelectorAll('[data-kbd]')).map((e) => e.innerText).join('\n'));
check(/次のボタン/.test(help) && /前のボタン/.test(help) && /C-w o/.test(help.split('[POP]')[1] || ''), 'help sheet lists the POP dialog keys and window keys', help.split('[POP]')[1]?.slice(0, 400));
await press('q');
// touch (single)
await page.evaluate(() => { window.__fx.quiet(); });
await page.evaluate(() => { window.__fx.log.length = 0; });
let c = await center(M());
await tap(c.x, c.y); await sleep(200);
eq((await fxLog(M())).filter((x) => x === 'quiet-open'), ['quiet-open'], 'single: tapping "Open Claude" clicks it');
check(!(await quietOpen(M())), 'single: dialog gone after the tap');
// the dialog appears while the composer is the focus target of our settle logic
await page.evaluate(() => { window.__fx.log.length = 0; document.getElementById('composer')?.blur(); window.__fx.quiet(); });
await sleep(1200);
check((await fxLog(M())).filter((x) => x === 'quiet-trap').length === 0, 'single: nothing steals focus from the dialog while it is open', await fxLog(M()));

/* ===== menus and listboxes are unchanged ===== */
await startSingle(1);
await press('/'); await waitMode(M(), 'POP');
const k0 = await page.evaluate(() => window.__fx.keys.length);
await press('j'); await press('Tab'); await press('Enter');
eq(await page.evaluate((n) => window.__fx.keys.slice(n), k0), ['j', 'Tab', 'Enter'], 'menu popup: j / Tab / Enter still go to the page');
await press('Control+j');
eq(await page.evaluate(() => window.__fx.keys.slice(-1)), ['ArrowDown'], 'menu popup: C-j is still ArrowDown');

/* ===== split view ===== */
await newPage({});
async function startSplit() {
  await page.setViewportSize(PORTRAIT);
  await page.goto('https://claude.ai' + S(2));
  await page.evaluate(() => { localStorage.clear(); });
  await page.goto('https://claude.ai' + S(2));
  await page.waitForFunction(() => window.__fx && document.querySelector('[data-kbd][data-mode]'));
  await sleep(300);
  await page.goto('https://claude.ai' + S(1));
  await page.waitForFunction(() => window.__fx && document.querySelector('[data-kbd][data-mode]'));
  await waitMode(M(), 'INS');
  await page.evaluate(() => sessionStorage.removeItem('kbd-claude.stay-single'));
  await page.setViewportSize(LAND);
  check(await waitUrl((u) => u.search.includes('kbd-split=')), 'split: landscape makes the shell');
  await page.waitForFunction(() => document.querySelectorAll('iframe').length === 2, null, { timeout: 8000 }).catch(() => {});
  check(await bothBooted(), 'split: both panes booted');
}
await startSplit();
useMouse = true;
const A = pane('a'), B = pane('b');
await A.evaluate(() => window.__fx.quiet()); await B.evaluate(() => window.__fx.quiet());
check(await waitMode(A, 'POP') && await waitMode(B, 'POP'), 'split: both panes show POP');
// taps: the inactive pane first, then the active one
let cb = await center(B);
await tap(cb.x, cb.y); await sleep(300);
eq((await fxLog(B)).filter((x) => x === 'quiet-open'), ['quiet-open'], 'split: tapping "Open Claude" in the INACTIVE pane clicks it');
eq(await fxLog(B).then((l) => l.filter((x) => x === 'quiet-trap')), [], 'split: no focus-trap fight in the inactive pane', await fxLog(B));
let ca = await center(A);
await tap(ca.x, ca.y); await sleep(300);
eq((await fxLog(A)).filter((x) => x === 'quiet-open'), ['quiet-open'], 'split: tapping "Open Claude" in the ACTIVE pane clicks it');
// keys: dialog in the left pane, C-w l goes right, C-w o leaves split
await A.evaluate(() => { window.__fx.log.length = 0; window.__fx.quiet(); }); await waitMode(A, 'POP'); await sleep(500);
await press('Control+w'); await press('l', 400);
check(await page.evaluate(() => new URLSearchParams(location.search).get('f')) === 'b', 'split: C-w l in POP moves to the right pane', page.url());
await press('Control+w'); await press('h', 400);
check(await page.evaluate(() => new URLSearchParams(location.search).get('f')) === 'a', 'split: C-w h in POP moves back');
await press('j'); eq(await activeText(A), 'Adjust quiet hours', 'split: j moves the cursor in the pane');
await press('Control+w'); await press('o');
check(await waitUrl((u) => !u.search.includes('kbd-split=')), 'split: C-w o in POP leaves the split view', page.url());

check(errors.length === 0, 'no console / page errors', errors.slice(0, 3));
await browser.close();
const total = ok + ng;
console.log(`\nquiet: ${ok}/${total} passed (${((ok / total) * 100).toFixed(1)}%)`);
process.exit(ng ? 1 : 0);
