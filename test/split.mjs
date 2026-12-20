// Landscape two-pane view (docs/USERSCRIPT.md section 10) against fixture-code.html served on every claude.ai path.
// The script is injected into every frame with context.addInitScript, like the Userscripts app does (no @noframes).
// Run: npm run build && node test/split.mjs
import { loadPlaywright } from './lib.mjs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const script = readFileSync(join(here, '..', 'dist', 'kbd-claude.user.js'), 'utf8');
const html = readFileSync(join(here, 'fixture-code.html'), 'utf8');

let ok = 0, ng = 0;
const check = (cond, name, extra = '') => { if (cond) { ok++; console.log('ok  ', name); } else { ng++; console.log('FAIL', name, extra === '' ? '' : '=> ' + JSON.stringify(extra)); } };
const eq = (got, want, name) => check(JSON.stringify(got) === JSON.stringify(want), name, { got, want });

const { chromium } = loadPlaywright();
const browser = await chromium.launch();
const S = (n) => `/code/session_S0${n}`;
const PORTRAIT = { width: 430, height: 932 };
const LAND = { width: 932, height: 430 };

const context = await browser.newContext({ viewport: PORTRAIT });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await context.route('https://claude.ai/**', (r) => (r.request().resourceType() === 'document'
  ? r.fulfill({ contentType: 'text/html', body: html }) : r.fulfill({ status: 204, body: '' })));
await context.addInitScript({ content: script });

const sleep = (ms) => page.waitForTimeout(ms);
const press = async (k, ms = 60) => { await page.keyboard.press(k); await sleep(ms); };
const waitFor = async (fn, arg, ms = 5000) => { try { await page.waitForFunction(fn, arg, { timeout: ms }); return true; } catch { return false; } };
const pane = (id) => page.frame({ name: `kbd-pane-${id}` });
const splitParam = () => page.evaluate(() => new URLSearchParams(location.search).get('kbd-split'));
const fParam = () => page.evaluate(() => new URLSearchParams(location.search).get('f'));
const isShell = () => page.evaluate(() => location.search.includes('kbd-split='));
const paneBooted = async (id) => { const f = pane(id); if (!f) return false; try { return await f.evaluate(() => !!document.querySelector('[data-kbd][data-mode]') && !!window.__fx); } catch { return false; } };
const bothBooted = async () => { for (let i = 0; i < 50; i++) { if (await paneBooted('a') && await paneBooted('b')) return true; await sleep(100); } return false; };
const chipMode = (f) => f.evaluate(() => document.querySelector('[data-kbd][data-mode]')?.dataset.mode);
const waitMode = async (f, m) => { try { await f.waitForFunction((x) => document.querySelector('[data-kbd][data-mode]')?.dataset.mode === x, m, { timeout: 4000 }); return true; } catch { return false; } };
const frameShadow = (f) => f.evaluate(() => document.querySelector('[data-kbd-frame]')?.style.boxShadow || '');
const top = (f) => f.evaluate(() => document.querySelector('[data-transcript-list]').scrollTop);
const toastText = (f = page) => f.evaluate(() => document.querySelector('[data-kbd-toast]')?.textContent || '');
const path = () => page.evaluate(() => location.pathname);
const rotate = async (size) => { await page.setViewportSize(size); };
const waitUrl = async (pred, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { if (pred(new URL(page.url()))) return true; await sleep(100); } return false; };

/** A normal session page in portrait with `n` visited before it (history [n, prev]). */
async function startSingle(prev, cur, pins = []) {
  await rotate(PORTRAIT);
  await page.goto('https://claude.ai' + S(prev));
  await page.evaluate((p) => { localStorage.clear(); localStorage.setItem('fx-pins', JSON.stringify(p)); }, pins.map((n) => `session_S0${n}`));
  await page.goto('https://claude.ai' + S(prev));
  await page.waitForFunction(() => window.__fx && document.querySelector('[data-kbd][data-mode]'));
  await sleep(300); // trackVisit
  await page.goto('https://claude.ai' + S(cur));
  await page.waitForFunction(() => window.__fx && document.querySelector('[data-kbd][data-mode]'));
  await waitMode(page.mainFrame(), 'INS');
  await page.evaluate(() => sessionStorage.removeItem('kbd-claude.stay-single'));
}

/* ===== 1. rotate to landscape: the shell with two panes ===== */
await startSingle(2, 1, [5, 3]);
await rotate(LAND);
check(await waitUrl((u) => u.search.includes('kbd-split=')), 'landscape: the page becomes /code?kbd-split=');
eq(await splitParam(), `${S(1)},${S(2)}`, 'kbd-split = <current>,<previous session>');
eq(await fParam(), 'a', 'f=a at the start');
check(await bothBooted(), 'both panes run the script and the fixture');
eq(await page.evaluate(() => Array.from(document.querySelectorAll('iframe')).map((f) => f.getAttribute('src'))), [S(1) + '#no_universal_links', S(2) + '#no_universal_links'], 'shell: two iframes with the right paths');
eq([await pane('a')?.evaluate(() => location.pathname), await pane('b')?.evaluate(() => location.pathname)], [S(1), S(2)], 'panes show the two sessions');
const widths = await page.evaluate(() => Array.from(document.querySelectorAll('iframe')).map((f) => Math.round(f.getBoundingClientRect().width)));
check(widths.length === 2 && Math.abs(widths[0] - widths[1]) <= 1 && widths[0] > 400, 'panes are side by side, half the width each', widths);
check(await page.evaluate(() => /maximum-scale=1/.test(document.querySelector('meta[name=viewport]')?.content || '')), 'shell viewport meta has maximum-scale=1');

/* ===== 2. the shell never starts the official app ===== */
eq(await page.evaluate(() => !!window.__appBooted), false, 'shell: the fixture app did not boot (window.stop)');
eq(await page.evaluate(() => !!window.__fx), false, 'shell: no __fx either');
eq(await pane('a').evaluate(() => !!window.__appBooted), true, 'pane: the app boots');

/* ===== 3. hello, active pane, frame colours ===== */
await pane('a').waitForFunction(() => document.querySelector('[data-kbd-frame]'));
check(await waitMode(pane('a'), 'INS'), 'left pane settles in INS');
const green = 'rgb(46, 158, 79)';
check((await frameShadow(pane('a'))).includes(green) && (await frameShadow(pane('a'))).includes('3px'), 'active (left) frame: 3px in the INS colour', await frameShadow(pane('a')));
const grey = await frameShadow(pane('b'));
check(grey.includes('136, 136, 136') && grey.includes('1px') && !grey.includes('3px'), 'inactive (right) frame: 1px grey', grey);
await press('Escape'); await waitMode(pane('a'), 'NOR');
await press('D', 200); // dump of the left pane
const dumpText = await pane('a').evaluate(() => document.querySelector('[data-kbd] textarea')?.value || '');
check(/split: role=pane-a active=true shell replied=true \(active=a hello a=true b=true/.test(dumpText), 'dump: split line of pane a shows hello of both panes and the active pane', dumpText.split('\n').find((l) => l.startsWith('split:')));
check(/hasFocus=(true|false)/.test(dumpText), 'dump: hasFocus is reported');
await press('Escape'); await waitMode(pane('a'), 'NOR'); // close the sheet

/* ===== 4. C-w l / C-w h move the keyboard; j scrolls only the right pane ===== */
await press('Control+w'); await press('l', 300);
eq(await fParam(), 'b', 'C-w l: the shell URL says f=b');
check(await waitMode(pane('b'), 'INS'), 'C-w l: the right pane settles (composer focused)');
check((await frameShadow(pane('b'))).includes('3px') && (await frameShadow(pane('a'))).includes('136, 136, 136'), 'frames swapped: right coloured, left grey', [await frameShadow(pane('a')), await frameShadow(pane('b'))]);
await press('Escape'); await waitMode(pane('b'), 'NOR');
const before = [await top(pane('a')), await top(pane('b'))];
await press('j');
const after = [await top(pane('a')), await top(pane('b'))];
check(after[0] === before[0] && after[1] > before[1], 'j in the right pane scrolls only the right pane', { before, after });
await press('Control+w'); await press('h', 300);
eq(await fParam(), 'a', 'C-w h: back to the left pane (f=a)');
check(await waitMode(pane('a'), 'INS'), 'C-w h: the left pane settles');
await press('Escape'); await waitMode(pane('a'), 'NOR');
const b2 = [await top(pane('a')), await top(pane('b'))];
await press('j');
const a2 = [await top(pane('a')), await top(pane('b'))];
check(a2[0] > b2[0] && a2[1] === b2[1], 'after C-w h, j scrolls only the left pane', { b2, a2 });

// C-w C-l / C-w C-h complete the sequence (not the Ctrl+h/j/k/l arrow aliases), from NOR ...
await press('Control+w'); await press('Control+l', 300);
eq(await fParam(), 'b', 'NOR: C-w C-l -> right pane');
check(await waitMode(pane('b'), 'INS'), 'C-w C-l: the right pane settles');
// ... and from INS with an empty composer
await press('Control+w'); await press('Control+h', 300);
eq(await fParam(), 'a', 'INS (empty composer): C-w C-h -> left pane');
await waitMode(pane('a'), 'INS');
await press('Control+w'); await press('Control+l', 300);
eq(await fParam(), 'b', 'INS (empty composer): C-w C-l -> right pane');
await press('Control+w'); await press('Control+h', 300);
await waitMode(pane('a'), 'INS');
await press('Escape'); await waitMode(pane('a'), 'NOR');
await page.mouse.click(700, 200); // inside the right pane
await sleep(200);
eq(await fParam(), 'b', 'tapping the right pane makes it the active one');
check((await frameShadow(pane('b'))).includes('3px') && (await frameShadow(pane('a'))).includes('136, 136, 136'), 'tap: frames follow', [await frameShadow(pane('a')), await frameShadow(pane('b'))]);
await pane('b').evaluate(() => document.activeElement?.blur?.());
await press('Control+w'); await press('h', 300);
eq(await fParam(), 'a', 'C-w h after a tap: left again');
// C-w C-w / C-w w: Vim's window cycle = the other pane (left pane is in NOR here)
await press('Escape'); await waitMode(pane('a'), 'NOR');
await press('Control+w'); await press('Control+w', 300);
eq(await fParam(), 'b', 'C-w C-w: to the other (right) pane');
check(await waitMode(pane('b'), 'INS'), 'C-w C-w: the right pane settles');
await press('Control+w'); await press('w', 300);
eq(await fParam(), 'a', 'INS (empty composer): C-w w back to the left pane');
eq([await pane('a')?.evaluate(() => location.pathname), await pane('b')?.evaluate(() => location.pathname)].join(), [S(1), S(2)].join(), 'C-w C-w / C-w w did not change any pane\'s session');

/* ===== 5. a session switch inside the right pane updates B and survives a reload ===== */
await press('Control+w'); await press('ArrowRight', 300);
await pane('b').waitForFunction(() => document.querySelector('[data-kbd][data-mode]'));
await press('Escape'); await waitMode(pane('b'), 'NOR');
await press('l', 600); // next pin: S05 (S02 is not pinned: the first pin)
check(await waitUrl((u) => decodeURIComponent(u.search).includes(`${S(1)},${S(5)}`), 4000), 'l in the right pane: B in the shell URL becomes the new session', await page.evaluate(() => location.search));
eq(await fParam(), 'b', 'f=b is kept');
await page.reload({ waitUntil: 'commit' }); // the shell never fires `load` (window.stop)
check(await bothBooted(), 'reloading the shell comes back with both panes');
eq([await pane('a')?.evaluate(() => location.pathname), await pane('b')?.evaluate(() => location.pathname)], [S(1), S(5)], 'reload: the same pair of sessions');
eq(await page.evaluate(() => !!window.__appBooted), false, 'reload: the shell still does not boot the app');

/* ===== 6. portrait: back to one screen on the active pane ===== */
await rotate(PORTRAIT);
check(await waitUrl((u) => !u.search.includes('kbd-split=') && u.pathname === S(5)), 'portrait: one screen on the active (right) pane path', await path());
check(await page.evaluate(() => !!window.__appBooted), 'single page: the app boots again');

/* ===== 7. a draft blocks the automatic switch; C-w v switches ===== */
await rotate(PORTRAIT);
await page.goto('https://claude.ai' + S(3));
await page.waitForFunction(() => window.__fx && document.querySelector('[data-kbd][data-mode]'));
await waitMode(page.mainFrame(), 'INS');
await page.evaluate(() => sessionStorage.removeItem('kbd-claude.stay-single'));
await page.keyboard.type('draft');
await rotate(LAND);
await sleep(900);
check(!(await isShell()) && (await toastText()).includes('下書き'), 'draft: no switch, a toast says so', await toastText());
await press('Escape');
await press('Control+w'); await press('v', 200);
check(await waitUrl((u) => u.search.includes('kbd-split=')), 'C-w v switches to two panes even with a draft');
eq((await splitParam()).split(',')[0], S(3), 'C-w v: the left pane is the current session');
await bothBooted();

/* ===== 8. C-w o: one screen, and no automatic switch after that ===== */
await pane('a').waitForFunction(() => document.querySelector('[data-kbd][data-mode]'));
await press('Escape'); await waitMode(pane('a'), 'NOR');
await press('Control+w'); await press('o', 200);
check(await waitUrl((u) => !u.search.includes('kbd-split=') && u.pathname === S(3)), 'C-w o: back to one screen (landscape stays)', await path());
await page.waitForFunction(() => window.__fx && document.querySelector('[data-kbd][data-mode]'));
await rotate(PORTRAIT); await sleep(700);
await rotate(LAND); await sleep(1200);
check(!(await isShell()), 'after C-w o: rotating to landscape again does not switch');
eq(await page.evaluate(() => sessionStorage.getItem('kbd-claude.stay-single')), '1', 'the stay-single flag is in sessionStorage');

/* ===== 9. single page: C-w l only toasts; C-w w is still "next pin" ===== */
await startSingle(2, 1, [5, 3]);
await page.waitForFunction(() => document.querySelector('[data-kbd][data-mode]'));
await press('Escape'); await waitMode(page.mainFrame(), 'NOR');
const hard0 = await page.evaluate(() => window.__fx.hard);
await press('Control+w'); await press('l', 200);
check((await toastText()).includes('2 画面ではありません') && (await path()) === S(1), 'single: C-w l only shows a toast and does not move', { t: await toastText(), p: await path() });
await press('Control+w'); await press('w', 200);
check(await waitFor((p) => location.pathname === p, S(5)), 'single: C-w w still goes to the next pin', await path());
eq(await page.evaluate(() => window.__fx.hard), hard0, 'no hard load happened in between');
await waitMode(page.mainFrame(), 'INS'); await press('Escape'); await waitMode(page.mainFrame(), 'NOR');
await press('Control+l'); // outside a sequence: still the new alias for l = next pin
check(await waitFor((p) => location.pathname === p, S(3)), 'single: plain C-l is still "next pin"', await path());

check(errors.length === 0, 'no console / page errors', errors.slice(0, 3));

/* ===== shell: banner meta gone before window.stop(), viewport-fit=cover, safe-area padding ===== */
{
  const c3 = await browser.newContext({ viewport: LAND });
  await c3.route('https://claude.ai/**', (r) => (r.request().resourceType() === 'document'
    ? r.fulfill({ contentType: 'text/html', body: html }) : r.fulfill({ status: 204, body: '' })));
  // runs before the userscript: plant the official banner meta (as if the head was already parsed) and watch window.stop()
  await c3.addInitScript(() => {
    if (window !== top || !location.search.includes('kbd-split=')) return;
    const m = document.createElement('meta'); m.name = 'apple-itunes-app'; m.content = 'app-id=1';
    const de = document.documentElement || document.appendChild(document.createElement('html'));
    const hd = document.head || de.appendChild(document.createElement('head'));
    hd.appendChild(m);
    const orig = window.stop.bind(window);
    window.stop = () => { window.__metaAtStop = !!document.querySelector('meta[name="apple-itunes-app"]'); orig(); };
  });
  await c3.addInitScript({ content: script });
  const p3 = await c3.newPage();
  await p3.goto('https://claude.ai/code?kbd-split=/code/session_S01,/code/session_S02&f=a', { waitUntil: 'commit' });
  await p3.waitForTimeout(1500);
  const st = await p3.evaluate(() => ({ atStop: window.__metaAtStop, now: !!document.querySelector('meta[name="apple-itunes-app"]'),
    vp: document.querySelector('meta[name="viewport"]')?.content || '', island: document.querySelector('[data-kbd-shell]')?.dataset.island,
    pad: (() => { const r = document.querySelector('[data-kbd-shell]'); return r ? r.style.paddingLeft + '|' + r.style.paddingRight : ''; })() }));
  eq(st.atStop, false, 'shell: the app-banner meta is removed before window.stop()');
  eq(st.now, false, 'shell: no app-banner meta afterwards');
  check(/viewport-fit=cover/.test(st.vp) && /maximum-scale=1/.test(st.vp), 'shell: viewport meta has viewport-fit=cover and maximum-scale=1', st.vp);
  check(/safe-area-inset-left/.test(st.pad) && /safe-area-inset-right/.test(st.pad) && !!st.island, 'shell: safe-area padding on both sides', st);
  await c3.close();
}

/* ===== tablet / desktop screen: landscape never auto-splits ===== */
{
  const big = await browser.newContext({ viewport: LAND, screen: { width: 1366, height: 1024 } });
  await big.route('https://claude.ai/**', (r) => (r.request().resourceType() === 'document'
    ? r.fulfill({ contentType: 'text/html', body: html }) : r.fulfill({ status: 204, body: '' })));
  await big.addInitScript({ content: script });
  const p2 = await big.newPage();
  await p2.goto('https://claude.ai' + S(1));
  await p2.waitForTimeout(2500);
  check(!(await p2.evaluate(() => location.search.includes('kbd-split='))), 'large screen (1366x1024) in landscape: no automatic split', await p2.evaluate(() => location.href));
  await big.close();
}
await browser.close();
const total = ok + ng;
console.log(`\nsplit: ${ok}/${total} passed (${Math.round((ok / total) * 100)}%)`);
process.exit(ng ? 1 : 0);
