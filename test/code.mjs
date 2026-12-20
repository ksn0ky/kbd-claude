// Keyboard-only behaviour tables for the stage B userscript against fixture-code.html, served as
// https://claude.ai/code/... (docs/USERSCRIPT.md section 8). 390x844 and 430x932.
// Run: npm run build:userscript && node userscript/test/code.mjs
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

async function run(w, h) {
  const tag = `${w}x${h}`;
  const t = (s) => `${tag} ${s}`;
  const context = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await context.route('https://claude.ai/**', (r) => (r.request().resourceType() === 'document'
    ? r.fulfill({ contentType: 'text/html', body: html }) : r.fulfill({ status: 204, body: '' })));
  await context.addInitScript({ content: script });

  /* ---- helpers ---- */
  const chipMode = () => page.evaluate(() => document.querySelector('[data-kbd][data-mode]')?.dataset.mode);
  const chipText = () => page.evaluate(() => document.querySelector('[data-kbd][data-mode]')?.textContent);
  const waitMode = async (m, ms = 4000) => { try { await page.waitForFunction((x) => document.querySelector('[data-kbd][data-mode]')?.dataset.mode === x, m, { timeout: ms }); return true; } catch { return false; } };
  const waitFor = async (fn, arg, ms = 4000) => { try { await page.waitForFunction(fn, arg, { timeout: ms }); return true; } catch { return false; } };
  const waitAsk = () => waitFor(() => !!document.activeElement?.closest?.('[data-approval-card-root]'), null, 3000);
  const arrive = (p) => waitFor((x) => location.pathname === x && document.activeElement?.id === 'composer', p, 4000);
  const sleep = (ms) => page.waitForTimeout(ms);
  const press = async (k, ms = 40) => { await page.keyboard.press(k); await sleep(ms); };
  const type = async (s) => { for (const c of s) await press(c, 10); };
  const top = () => page.evaluate(() => document.querySelector('[data-transcript-list]').scrollTop);
  const maxTop = () => page.evaluate(() => { const s = document.querySelector('[data-transcript-list]'); return s.scrollHeight - s.clientHeight; });
  const clientH = () => page.evaluate(() => document.querySelector('[data-transcript-list]').clientHeight);
  const setTop = (v) => page.evaluate((x) => { document.querySelector('[data-transcript-list]').scrollTop = x; }, v);
  const log = () => page.evaluate(() => window.__fx.log.map((e) => (e.n !== undefined && e.type !== 'hardload' ? `${e.type}:${e.n}` : e.type)));
  const logLen = () => page.evaluate(() => window.__fx.log.length);
  const logFrom = async (i) => (await log()).slice(i);
  const keysLog = () => page.evaluate(() => window.__fx.keys.slice());
  const path = () => page.evaluate(() => location.pathname);
  const hard = () => page.evaluate(() => window.__fx.log.filter((e) => e.type === 'hardload').length + 0 * window.__fx.hard);
  const hardN = () => page.evaluate(() => window.__fx.hard);
  const toastText = () => page.evaluate(() => document.querySelector('[data-kbd-toast]')?.textContent || '');
  const active = () => page.evaluate(() => {
    const a = document.activeElement;
    if (!a || a === document.body) return 'body';
    const opt = a.getAttribute('data-cds-option');
    return a.tagName.toLowerCase() + (a.id ? '#' + a.id : '') + (opt !== null ? `[opt${opt}]` : '') + (a.getAttribute('aria-label') ? `[${a.getAttribute('aria-label')}]` : '');
  });
  const sel = () => page.evaluate(() => Array.from(document.querySelectorAll('[data-kbd-sel]')).map((e) => e.getAttribute('data-cds-option') ?? e.tagName));
  const listRows = () => page.evaluate(() => Array.from(document.querySelectorAll('[data-kbd-row]')).map((r) => r.textContent));
  const listCursor = () => page.evaluate(() => Array.from(document.querySelectorAll('[data-kbd-row]')).findIndex((r) => r.getAttribute('aria-current') === 'true'));
  /** The official pins as the page shows them: the Pinned section's own rows (nested children are not pins). */
  const pins = () => page.evaluate(() => Array.from(document.querySelectorAll('[data-testid="sidebar-pinned"] a[data-row-main-button]'))
    .filter((a) => !a.closest('[data-pinned-family]')).map((a) => a.getAttribute('href').replace('/code/session_', '')));
  const sheetText = () => page.evaluate(() => document.querySelector('[data-kbd] textarea')?.value || document.querySelector('[data-kbd] [data-kbd-scroll]')?.innerText || '');
  const sidebarState = () => page.evaluate(() => document.getElementById('frame-peek-popover').getAttribute('data-side-sheet'));
  const popupOpen = () => page.evaluate(() => window.__fx.popupOpen());
  const composerText = () => page.evaluate(() => document.getElementById('composer')?.textContent || '');

  async function load(p, { keep = false, query = '' } = {}) {
    if (!keep) { try { await page.evaluate(() => localStorage.clear()); } catch { /* about:blank */ } }
    await page.goto('https://claude.ai' + p + query);
    await page.waitForFunction(() => window.__fx && document.querySelector('[data-kbd][data-mode]'));
  }
  /** Session page, default mode reached (INS), then optionally leave to NOR. */
  async function session(n, { nor = false, keep = false, query = '' } = {}) {
    await load(S(n), { keep, query });
    await waitMode('INS');
    if (nor) { await press('Escape'); await waitMode('NOR'); }
  }
  const snap = async (base) => ({
    mode: await chipMode(), active: await active(), popup: await popupOpen(), sidebar: await sidebarState(),
    log: await logFrom(base), scroll: await top(), toast: await toastText(), sel: await sel(), sheet: await page.evaluate(() => !!document.querySelector('[data-kbd] textarea, [data-kbd-row]')),
  });

  /* ================= 1. default mode, chip, no stray scrolling ================= */
  await session(1);
  check(await chipMode() === 'INS' && await active() === 'div#composer[Prompt]', t('session page loads in INS with the composer focused'), { m: await chipMode(), a: await active() });
  check(!(await chipText()).includes('?'), t('clean fixture: chip has no ?'), await chipText());
  await type('draft');
  await press('Escape');
  check(await chipMode() === 'NOR' && await active() === 'body', t('Esc: INS -> NOR (blurred)'));
  check((await composerText()) === 'draft', t('draft kept'));
  eq(await keysLog().then((k) => k.includes('Escape')), false, t('our Esc never reaches the page'));

  /* ================= 2. scrolling table (NOR) ================= */
  // page-sized scrolls: ±2 px, because the skin's text-size-adjust makes layout fractional and Chromium snaps scrollTop
  await load(S(1)); await waitMode('INS'); await press('Escape'); await waitMode('NOR');
  const max = await maxTop(); const ch = await clientH();
  check(max > ch * 2, t('fixture transcript is at least 3 screens'), { max, ch });
  const scrollTable = [
    ['j', 56], ['ArrowDown', 112], ['k', 56], ['ArrowUp', 0], ['3 j', 168], ['2 k', 56],
  ];
  for (const [keys, want] of scrollTable) {
    for (const k of keys.split(' ')) await press(k);
    eq(await top(), want, t(`${keys} -> scrollTop ${want}`));
  }
  await press('Control+d'); check(Math.abs((await top()) - (56 + (await clientH()) / 2)) <= 2, t('C-d half page down'));
  await press('Control+u'); check(Math.abs((await top()) - 56) <= 2, t('C-u half page up'));
  await press('Control+f'); check(Math.abs((await top()) - (56 + (await clientH()) * 0.9)) <= 2, t('C-f 0.9 page down'));
  await press('Control+b'); check(Math.abs((await top()) - 56) <= 2, t('C-b 0.9 page up'));
  await press('g'); eq(await top(), 0, t('g -> top'));
  await press('G'); await sleep(200); check(Math.abs((await top()) - (await maxTop())) <= 1, t('G -> bottom'));
  await press('g');
  const rowTops = () => page.evaluate(() => { const sc = document.querySelector('[data-transcript-list]'); const t0 = sc.getBoundingClientRect().top; return Array.from(document.querySelectorAll('[data-testid="transcript-row"]')).map((r) => Math.round(r.getBoundingClientRect().top - t0)); });
  await setTop(30);
  await press('}');
  check((await rowTops()).some((d) => Math.abs(d) <= 1) && await top() > 30, t('} aligns the next row with the scroller top'), await rowTops().then((r) => r.slice(0, 4)));
  const t1 = await top();
  await press('}'); const t2 = await top();
  await press('{'); check(Math.abs((await top()) - t1) <= 1 && t2 > t1, t('{ goes back to the previous row'), { t1, t2, now: await top() });
  eq(await page.evaluate(() => [scrollY, document.querySelector('.dframe-nav-scroll').scrollTop]), [0, 0], t('window and sidebar list never scroll'));
  const kk = await keysLog();
  check(!kk.includes('j') && !kk.includes('k') && !kk.includes('G'), t('handled keys are not passed to the page'), kk);
  await press('x');
  check((await keysLog()).includes('x'), t('unbound key reaches the page'));

  /* prefix / count time out after 1 s */
  await press('g');
  await press('z'); await sleep(1200); await press('a');
  check((await log()).filter((x) => x === 'toggle').length === 0 && await chipMode() === 'INS', t('z then a after 1.2 s: no toggle, a is a fresh key (-> INS)'));
  await press('Escape'); await waitMode('NOR'); await press('g');
  await press('4'); await sleep(1200); await press('j');
  eq(await top(), 56, t('count 4 then j after 1.2 s scrolls one line only'));
  // synthetic events are ignored
  await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true })));
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true })));
  eq(await top(), 56, t('synthetic keydown is ignored'));

  /* ================= 3. INS: everything goes to the page except the few keys ================= */
  await session(1);
  await type('jk');
  check(await composerText() === 'jk', t('INS: letters typed into the composer'));
  await press('Control+w'); await press('w');
  check((await keysLog()).includes('w') && !(await toastText()).includes('ピン'), t('INS with a draft: C-w w goes to the page'), await toastText());
  await press('Escape'); await waitMode('NOR');
  await page.evaluate(() => { const c = document.getElementById('composer'); c.textContent = ''; c.setAttribute('data-doc-empty', 'true'); });
  await press('i'); await waitMode('INS');
  await press('Control+w'); await press('w');
  check((await toastText()).includes('ピン'), t('INS + empty composer: C-w w is ours (no pins toast)'), await toastText());
  await press('Control+Tab'); check((await toastText()).includes('ピン'), t('INS: C-Tab is ours even with... (no pins toast)'));
  for (const k of ['i', 'a', 'o']) {
    await press('Escape'); await waitMode('NOR');
    await press(k);
    check(await chipMode() === 'INS', t(`${k} -> INS`));
  }
  await type('Z');
  await press('Escape');
  await press('i'); await type('X');
  check((await composerText()).endsWith('ZX'), t('caret at the end of the draft'), await composerText());
  await press('Escape');

  /* ================= 4. Rewind u, z a, y y ================= */
  await session(1, { nor: true });
  await setTop(Math.round((await maxTop()) / 2));
  const expectedRewind = await page.evaluate(() => {
    const sc = document.querySelector('[data-transcript-list]'); const r = sc.getBoundingClientRect(); const y = r.top + r.height / 2;
    let pick = null;
    for (const row of document.querySelectorAll('[data-perf-row="human"]')) { const b = row.getBoundingClientRect(); if (b.bottom > 0 && b.top < innerHeight && b.top <= y) pick = row; }
    return pick ? Number(pick.querySelector('[data-rewind]').getAttribute('data-rewind')) : -1;
  });
  let b0 = await logLen();
  await press('u');
  eq(await logFrom(b0), [`rewind:${expectedRewind}`], t('u rewinds the user row at/above the centre'));
  await page.evaluate(() => window.__fx.rewindDisabled(true));
  b0 = await logLen(); await press('u');
  check((await toastText()).includes('実行中は巻き戻せません') && (await logFrom(b0)).length === 0, t('u while Rewind is disabled -> toast, no click'), await toastText());
  await page.evaluate(() => window.__fx.rewindDisabled(false));
  b0 = await logLen(); await press('z'); await press('a');
  check((await logFrom(b0)).join().startsWith('toggle'), t('z a toggles the row toggle nearest the centre'), await logFrom(b0));
  const tglExpected = await page.evaluate(() => {
    const sc = document.querySelector('[data-transcript-list]'); const r = sc.getBoundingClientRect(); const y = r.top + r.height / 2;
    let best = null, bd = 1e9;
    for (const b of document.querySelectorAll('button[data-cds-row-toggle]')) { const q = b.getBoundingClientRect(); if (q.bottom <= 0 || q.top >= innerHeight) continue; const d = y >= q.top && y <= q.bottom ? 0 : Math.min(Math.abs(q.top - y), Math.abs(q.bottom - y)); if (d < bd) { bd = d; best = b; } }
    return best ? best.getAttribute('data-tool') : null;
  });
  check((await log()).includes('toggle') && tglExpected !== null, t('z a picked a toggle'), tglExpected);
  b0 = await logLen(); await press('y'); await press('y');
  check((await logFrom(b0)).join() === 'copy' && (await toastText()) === 'コピー', t('y y clicks the nearest copy button + toast'), await logFrom(b0));
  await press('G'); await sleep(300);
  b0 = await logLen(); await press('y'); await press('y');
  check((await logFrom(b0)).includes('copy'), t('y y at the bottom (last assistant row: tail actions or row button) copies'), await logFrom(b0));

  /* ================= 5. official pins (the sidebar's Pinned section), history, navigation ================= */
  // fixture state: pins live in localStorage 'fx-pins' (display order); seed() puts them in an order our script never saw
  const seed = async (ids, { n = 1, nor = true, query = '' } = {}) => {
    await load(S(n));
    await page.evaluate((x) => localStorage.setItem('fx-pins', JSON.stringify(x.map((i) => 'session_' + i))), ids);
    await session(n, { keep: true, nor, query });
  };
  const waitPins = (want, ms = 3000) => waitFor((w) => JSON.stringify(Array.from(document.querySelectorAll('[data-testid="sidebar-pinned"] a[data-row-main-button]'))
    .filter((a) => !a.closest('[data-pinned-family]')).map((a) => a.getAttribute('href').replace('/code/session_', ''))) === JSON.stringify(w), want, ms);
  const waitToast = (s, ms = 3000) => waitFor((x) => (document.querySelector('[data-kbd-toast]')?.textContent || '').includes(x), s, ms);
  const menuOpenNow = () => page.evaluate(() => window.__fx.menuOpen());
  const fxMenuLog = () => page.evaluate(() => window.__fx.log.filter((e) => e.type.startsWith('menu')).map((e) => e.type + (e.n ? ':' + e.n : '')));
  const pinIsNested = (n) => page.evaluate((x) => !!document.querySelector(`[data-testid="sidebar-pinned"] [data-pinned-family] a[href="/code/session_${x}"]`), n);
  const visit = async (n) => { // open a sidebar session by its anchor, settle in NOR
    await page.evaluate((x) => document.querySelector(`a[href="/code/session_${x}"]`).click(), n);
    await waitFor((x) => location.pathname === '/code/session_' + x, n); await sleep(700); await press('Escape'); await waitMode('NOR');
  };

  await session(1, { nor: true });
  eq(await pins(), [], t('the fixture starts with no official pins'));
  await press('p');
  check(await waitPins(['S01']), t('p pins the current session: it shows up in the official Pinned section'), await pins());
  check(await waitToast('ピン留め'), t('toast ピン留め'), await toastText());
  await sleep(300);
  eq([await sidebarState(), await chipMode(), await menuOpenNow(), await active()], ['shut', 'NOR', false, 'body'], t('after p: sidebar still shut, chip NOR, menu closed, focus restored'));
  eq((await log()).includes('sidebar-open'), false, t('p did not need to open the sidebar'));
  eq(await fxMenuLog(), ['menu-open', 'menu-item:Pin', 'menu-close'], t('p drove the row menu: open, Pin, close'));
  await press('p');
  check(await waitPins([]), t('p again unpins (the Pinned section is empty)'), await pins());
  check(await waitToast('ピン解除'), t('toast ピン解除'), await toastText());
  await sleep(300);
  eq([await sidebarState(), await chipMode(), await menuOpenNow()], ['shut', 'NOR', false], t('after unpin: sidebar shut, NOR, menu closed'));
  // a second p while the first is still running
  await page.keyboard.press('p'); await page.keyboard.press('p'); await sleep(20);
  check((await toastText()).includes('処理中'), t('a second p while one is running -> 処理中'), await toastText());
  check(await waitPins(['S01']), t('the first p still completes'), await pins());
  await sleep(300);
  eq(await fxMenuLog().then((l) => l.filter((x) => x === 'menu-open').length), 3, t('the second p did not open another menu'));
  eq(await fxMenuLog(), ['menu-open', 'menu-item:Pin', 'menu-close', 'menu-open', 'menu-item:Unpin', 'menu-close', 'menu-open', 'menu-item:Pin', 'menu-close'], t('default fixture: each p is exactly one menu-open and one menu-close (no double press)'));

  // old private pins are removed on start
  await session(1, { keep: true, nor: true });
  await page.evaluate(() => localStorage.setItem('kbd-claude.pins', '[{"path":"/code/session_S02","title":"x"}]'));
  await load(S(1), { keep: true }); await waitMode('INS');
  eq(await page.evaluate(() => localStorage.getItem('kbd-claude.pins')), null, t('the old kbd-claude.pins is removed at start'));

  // navigation in the OFFICIAL order (seeded as S05, S01, S03: not the order they were pinned in)
  await seed(['S05', 'S01', 'S03']);
  eq(await pins(), ['S05', 'S01', 'S03'], t('(setup) official order S05, S01, S03; S08 is nested under S05 and is no pin'));
  const h0 = await hardN();
  await press('l'); await arrive(S(3)); eq(await path(), S(3), t('l: next pin in the official order'));
  check(await hardN() === h0, t('pin navigation by anchor click is not a hard load'));
  check(await active() === 'div#composer[Prompt]', t('after switching: composer focused (INS)'), await active());
  await press('Escape'); await waitMode('NOR');
  await press('l'); await arrive(S(5)); eq(await path(), S(5), t('l wraps from the last pin to the first'));
  await press('Escape');
  await press('h'); await arrive(S(3)); eq(await path(), S(3), t('h wraps from the first pin to the last'));
  await press('Escape');
  await press('h'); await arrive(S(1)); eq(await path(), S(1), t('h -> previous pin'));
  await press('Escape');
  await press('1'); await press('g'); await arrive(S(5)); eq(await path(), S(5), t('1 g opens the first official pin'));
  await press('Escape'); await press('3'); await press('g'); await arrive(S(3)); eq(await path(), S(3), t('3 g opens the third official pin'));
  await press('Escape'); await press('2'); await press('g'); await arrive(S(1)); eq(await path(), S(1), t('2 g opens the second official pin'));
  await press('Escape'); await press('4'); await press('g'); await sleep(100);
  check((await toastText()).includes('4'), t('4 g: the nested child is not a pin -> toast'), await toastText());
  await press('Escape'); await press('9'); await press('g'); await sleep(100);
  check((await toastText()).includes('9'), t('9 g with no such pin -> toast'), await toastText());
  await press('Escape'); await waitMode('NOR');
  check(await hardN() === h0, t('no hard load during pin navigation'));
  // last visited
  await press('Control+w'); await press('p'); await arrive(S(3));
  eq(await path(), S(3), t('C-w p -> the session visited before'));
  await press('Escape');
  await press('Control+w'); await press('p'); await arrive(S(1)); eq(await path(), S(1), t('C-w p again -> back'));
  await press('Escape');
  await press('Control+w'); await press('W'); await arrive(S(5)); eq(await path(), S(5), t('C-w W -> previous pin'));
  await press('Escape');
  await press('Control+w'); await press('w'); await arrive(S(1)); eq(await path(), S(1), t('C-w w -> next pin'));
  await press('Escape');
  await press('Control+w'); await press('Control+w'); await arrive(S(3)); eq(await path(), S(3), t('C-w C-w -> next pin'));
  await press('Escape');
  await press('Control+Shift+Tab'); await arrive(S(1)); eq(await path(), S(1), t('C-S-Tab -> previous pin'));
  await press('Control+Tab'); await arrive(S(3)); eq(await path(), S(3), t('C-Tab (also from INS) -> next pin'));
  // from a non-pinned session: l = first pin, h = last pin
  await visit('S07');
  await press('l'); await arrive(S(5)); eq(await path(), S(5), t('not on a pin: l -> first pin'));
  await press('Escape'); await visit('S07');
  await press('h'); await arrive(S(3)); eq(await path(), S(3), t('not on a pin: h -> last pin'));
  // the nested child counts from its head (S05)
  await press('Escape'); await visit('S08');
  eq(await pinIsNested('S08'), true, t('(setup) S08 is nested under the pinned S05'));
  await press('l'); await arrive(S(1)); eq(await path(), S(1), t('on the nested child: l -> the pin after its head'));
  await press('Escape'); await visit('S08');
  await press('h'); await arrive(S(3)); eq(await path(), S(3), t('on the nested child: h -> the pin before its head (wrapped)'));
  // q: unpin current, open the one that followed (wrapping); decided before unpinning
  await press('Escape'); await visit('S01');
  await press('q'); await arrive(S(3));
  check(await waitPins(['S05', 'S03']), t('q unpins the current session officially'), await pins());
  eq(await path(), S(3), t('q opens the pin that followed'));
  await press('Escape'); await press('q'); await arrive(S(5));
  check(await waitPins(['S05']), t('q on the last pin: unpinned, wraps to the first'), await pins());
  eq(await path(), S(5), t('q wrapped to S05'));
  await sleep(200);
  eq(await sidebarState(), 'shut', t('q left the sidebar shut'));
  await press('Escape'); await press('q'); await sleep(150);
  check(await waitPins([]), t('q until no pins remain'), await pins());
  await waitFor(() => location.pathname === '/code', null, 3000);
  eq(await path(), '/code', t('q with no pins left -> /code (new session)'));
  check(await arrive('/code') && await active() === 'div#composer[Prompt]', t('home composer focused after q'));
  await press('Escape');
  await press('l'); check((await toastText()).includes('ピン'), t('l with no pins -> toast'));

  // the Pinned section is collapsed (and shows no rows): reading expands it first
  await seed(['S05', 'S01', 'S03'], { query: '?pinned=collapsed' });
  eq(await pins(), [], t('(setup) collapsed Pinned section has no rows'));
  await press('l'); await arrive(S(3)); eq(await path(), S(3), t('collapsed section: l still finds the pins (official order)'));
  eq(await page.evaluate(() => document.querySelector('[data-testid="sidebar-pinned"] button[data-group-toggle]').getAttribute('aria-expanded')), 'true', t('the section was expanded to read it'));
  await press('Escape');
  await seed([], { query: '?pinned=collapsed' });
  await press('p');
  check(await waitPins(['S01']), t('collapsed section: p pins'), await pins());
  await sleep(300);
  // the menu only opens while the sidebar is open: the script opens it, and shuts it again
  await seed(['S05'], { n: 3, query: '?menu=needsidebar' });
  const bs = await logLen();
  await press('p');
  check(await waitPins(['S05', 'S03']), t('needsidebar: p pins after opening the sidebar itself'), await pins());
  await sleep(300);
  eq([(await logFrom(bs)).filter((x) => x.startsWith('sidebar')), await sidebarState(), await chipMode()], [['sidebar-open', 'sidebar-shut'], 'shut', 'NOR'], t('needsidebar: the sidebar was opened and shut again, chip NOR'));
  // the menu opens while the sidebar is shut but is hidden with its anchor: never press the (toggling) trigger again
  await seed(['S05'], { n: 3, query: '?menu=hiddenshut' });
  const bh = await logLen();
  await press('p');
  check(await waitPins(['S05', 'S03']), t('hiddenshut: p pins'), await pins());
  await sleep(300);
  await press('p');
  check(await waitPins(['S05']), t('hiddenshut: p unpins'), await pins());
  await sleep(300);
  const lh = await logFrom(bh);
  eq([lh.filter((x) => x === 'menu-open').length, lh.filter((x) => x === 'menu-close').length, lh.some((x) => x.startsWith('sidebar')), await sidebarState(), await chipMode()],
    [2, 2, false, 'shut', 'NOR'], t('hiddenshut: one menu-open and one menu-close per p, the sidebar never opened, NOR'));
  check(!(await toastText()).includes('操作できませんでした'), t('hiddenshut: no failure toast'), await toastText());
  // no pin item in the menu (failure path): toast, menu closed, nothing changed
  await seed(['S05'], { n: 3, query: '?menu=nopin' });
  await press('p');
  check(await waitToast('公式のピン留めを操作できませんでした'), t('nopin: failure toast'), await toastText());
  check(!(await toastText()).includes('ダンプ'), t('nopin: no dump sentence'), await toastText());
  await sleep(400);
  eq([await pins(), await menuOpenNow(), await sidebarState(), await chipMode()], [['S05'], false, 'shut', 'NOR'], t('nopin: pins unchanged, menu closed, sidebar shut, NOR'));
  await press('q'); await sleep(500);
  eq([await path(), await pins()], [S(3), ['S05']], t('nopin: q (not pinned) does not move'));
  await seed(['S05', 'S03'], { n: 3, query: '?menu=nopin' });
  await press('q'); await waitToast('公式のピン留めを操作できませんでした'); await sleep(400);
  eq([await path(), await pins(), await menuOpenNow()], [S(3), ['S05', 'S03'], false], t('nopin: q that fails does not move to the next pin'));
  // the failure never sends anything anywhere: every request outside claude.ai is recorded and must stay empty
  const ctx2 = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
  const page2 = await ctx2.newPage();
  await ctx2.route('https://claude.ai/**', (r) => (r.request().resourceType() === 'document'
    ? r.fulfill({ contentType: 'text/html', body: html }) : r.fulfill({ status: 204, body: '' })));
  const foreign = [];
  await ctx2.route((u) => u.hostname !== 'claude.ai', async (r) => { foreign.push(r.request().url()); await r.abort(); });
  await ctx2.addInitScript({ content: script });
  await page2.addInitScript(() => localStorage.setItem('fx-pins', JSON.stringify(['session_S05'])));
  await page2.goto('https://claude.ai' + S(3) + '?menu=nopin');
  await page2.waitForFunction(() => window.__fx && document.querySelector('[data-kbd][data-mode]'));
  await page2.waitForTimeout(300);
  await page2.keyboard.press('Escape'); await page2.waitForTimeout(100);
  await page2.keyboard.press('p');
  await page2.waitForFunction(() => (document.querySelector('[data-kbd-toast]')?.textContent || '').includes('公式のピン留め'), null, { timeout: 4000 }).catch(() => {});
  await page2.waitForTimeout(1500);
  check(foreign.length === 0, t('nopin: no request leaves claude.ai'), foreign);
  eq(await page2.evaluate(() => (document.querySelector('[data-kbd-toast]')?.textContent || '')), '公式のピン留めを操作できませんでした', t('failure toast is the plain message'));
  eq(await page2.evaluate(() => window.__fx.menuOpen()), false, t('menu closed after the failure'));
  await ctx2.close();
  // e: new session
  await session(1, { nor: true });
  const h1 = await hardN();
  await press('e'); await arrive('/code');
  eq(await path(), '/code', t('e -> /code'));
  check(await active() === 'div#composer[Prompt]' && await hardN() === h1, t('e: home composer focused, no hard load'), await active());

  /* ================= 6. list sheets on the shared choice core ================= */
  await seed(['S05', 'S01', 'S03'], { n: 3 });
  await press('s'); await waitMode('LST');
  const rows1 = await listRows();
  check(rows1.length === 8 && rows1[0].includes('Sample session 5') && rows1[1].includes('Sample session 1') && rows1[2].includes('Sample session 3') && rows1[2].includes('現在'), t('s: the official pins first (official order), then the other sessions, no duplicates'), rows1);
  check(rows1.slice(0, 3).every((r) => r.includes('★')) && rows1.slice(3).every((r) => !r.includes('★')), t('s: ★ on exactly the official pins (the nested child has none)'), rows1);
  check(rows1[3].includes('Sample session 2') && rows1[3].includes('?') && rows1[4].includes('Sample session 4') && rows1[5].includes('Sample session 8') && rows1.some((r) => r.includes('Sample session 5') && r.includes('?')), t('s: others: the sessions that were live at load first (sidebar order within the same moment), then those without a record in sidebar order, status glyphs'), rows1);
  check(rows1.some((r) => r.includes('Sample session 4') && r.includes('•')) && rows1.some((r) => r.includes('Sample session 3') && r.includes('…')) && rows1.some((r) => r.includes('Sample session 6') && r.includes('!')), t('s: glyphs ? … • !'));
  eq(await listCursor(), 2, t('s: initial cursor on the current session'));
  const listEdge = [['k', 1], ['k', 0], ['k', 0], ['j', 1], ['G', 7], ['j', 7], ['g', 0], ['5', null]];
  for (const [k, want] of listEdge) {
    await press(k);
    if (want !== null) eq(await listCursor(), want, t(`list: ${k} -> cursor ${want}`));
  }
  await waitFor(() => location.pathname !== '/code/session_S03', null, 3000);
  const dest = await path();
  check(await chipMode() !== 'LST' && !(await page.evaluate(() => !!document.querySelector('[data-kbd-row]'))), t('list: digit picks and closes'));
  eq(dest, S(4), t('list: digit 5 opened the fifth item'));
  await arrive(S(2)); await press('Escape');
  await press('s'); await waitMode('LST');
  await press('Enter'); await waitMode('INS'); check(await path() !== null, t('list: Enter picks the current row')); await press('Escape');
  await press('s'); await waitMode('LST'); await press('Space'); await waitMode('INS'); await press('Escape');
  // p in the list: the selected session is (un)pinned officially; the list is redrawn, the cursor stays on it
  await seed(['S05', 'S01', 'S03'], { n: 3 });
  await press('s'); await waitMode('LST');
  await press('p');
  check(await waitPins(['S05', 'S01']), t('list: p unpins the selected (current) session officially'), await pins());
  await sleep(300);
  const rows2 = await listRows();
  eq([rows2.length, await listCursor(), rows2[await listCursor()].includes('Sample session 3'), rows2[await listCursor()].includes('★'), await chipMode()], [8, 2, true, false, 'LST'], t('list: p redraws (S03 moves down to the top of the others, no ★), cursor stays on it, list stays open'));
  check((await toastText()).startsWith('ピン解除'), t('list: p toast'), await toastText());
  await press('p');
  check(await waitPins(['S05', 'S01', 'S03']), t('list: p again pins it (appended to the official order)'), await pins());
  await sleep(300);
  const rows3 = await listRows();
  eq([await listCursor(), rows3[await listCursor()].includes('★'), rows3[await listCursor()].includes('Sample session 3')], [2, true, true], t('list: pinned again, ★ back, cursor on it'));
  eq([await sidebarState(), await menuOpenNow()], ['shut', false], t('list: sidebar shut, menu closed'));
  await press('Escape'); check(await chipMode() !== 'LST', t('list: Esc closes'));
  await press('s'); await waitMode('LST'); await press('q'); check(await chipMode() !== 'LST', t('list: q closes'));
  await press('s'); await waitMode('LST'); await press('j'); await press('Control+BracketLeft');
  check(await chipMode() !== 'LST', t('list: Ctrl+[ closes'));
  /* r: waiting sessions (S02, S05; sidebar rows + home start card) */
  await session(1, { nor: true });
  await press('r'); await waitMode('LST');
  const rr = await listRows();
  check(rr.length === 2 && rr.every((x) => x.includes('?')), t('r: list of only the waiting sessions (deduplicated: the pinned duplicate row is not counted twice)'), rr);
  await press('2'); await arrive(S(5)); eq(await path(), S(5), t('r: digit 2 opens the second waiting session'));
  await press('Escape'); await page.evaluate(() => window.__fx.waiting(['session_S05', 'session_S06'])); await sleep(100);
  await press('r'); await arrive(S(6)); eq(await path(), S(6), t('r: a single waiting session (current excluded) opens directly'));
  await press('Escape'); await page.evaluate(() => window.__fx.waiting([])); await press('r');
  check((await toastText()) === '入力待ちなし', t('r: none waiting -> toast'));
  await load('/code'); await waitMode('INS'); await press('Escape'); await page.evaluate(() => window.__fx.waiting(['session_S04', 'session_S07']));
  await sleep(100); await press('r'); await waitMode('LST');
  check((await listRows()).length === 2, t('r on /code: waiting sessions from sidebar and the start card'), await listRows());
  await press('Escape');

  /* ================= 7. the question card (ASK) ================= */
  const cardFresh = async (opts = {}, { busy = false, draft = '' } = {}) => {
    await session(1);
    if (draft) { await type(draft); } else { await press('Escape'); await waitMode('NOR'); }
    if (busy) await page.evaluate(() => window.__fx.busy(true));
    await page.evaluate((o) => window.__fx.card(o), opts);
  };
  await cardFresh({ other: false });
  check(await waitAsk(), t('card appears while NOR -> ASK'));
  check(await active() === 'button[opt0]' && (await sel()).join() === '0', t('ASK starts on option 1 with the selection outline'), { a: await active(), s: await sel() });
  const ca = [['j', 1], ['j', 2], ['j', 2], ['ArrowDown', 2], ['k', 1], ['ArrowUp', 0]];
  for (const [k, n] of ca) { await press(k); eq([await active(), await chipMode()], [`button[opt${n}]`, 'ASK'], t(`ASK: ${k} -> option ${n + 1} (edge stop at the last)`)); }
  await press('G'); eq(await active(), 'button[opt2]', t('ASK: G -> last item'));
  const before = await top();
  await press('k'); await press('k'); await press('k');
  check(await chipMode() === 'NOR' && await active() === 'body', t('ASK: k at the first item -> NOR'), { m: await chipMode(), a: await active() });
  check(await top() < before, t('ASK: k at first item scrolled up'), { before, now: await top() });
  eq((await logFrom(1)).includes('stop'), false, t('no stop logged'));
  await press('j'); await press('j'); await press('j'); await sleep(60);
  check(await chipMode() === 'ASK', t('NOR: j at the bottom with a pending card -> ASK'), await chipMode());
  await press('k'); await press('k'); await press('k'); await setTop(0);
  await press('G'); await sleep(250);
  check(await chipMode() === 'ASK', t('NOR: G -> ASK'));
  await press('g'); await sleep(60);
  check(await chipMode() === 'NOR' && await top() === 0, t('ASK: g leaves the card and goes to the top'), { m: await chipMode(), t: await top() });
  // away stays away while the card is pending
  await page.evaluate(() => window.__fx.busy(true)); await sleep(350);
  check(await chipMode() === 'NOR', t('askAway: no re-entry while the same card is pending'));
  await page.evaluate(() => window.__fx.uncard()); await sleep(250); await page.evaluate(() => window.__fx.card({ other: false }));
  check(await waitAsk(), t('askAway cleared when the card went: a new card -> ASK'));
  // digits, Enter, Space
  const b1 = await logLen(); await press('2');
  eq(await logFrom(b1), ['option:2'], t('ASK: digit 2 picks option 2 (once)'));
  check(await page.evaluate(() => !document.querySelector('[data-cds-option]')), t('the card is gone after the pick'));
  await page.evaluate(() => window.__fx.card({ other: false })); await waitAsk();
  const b2 = await logLen(); await press('j'); await press('Enter');
  eq(await logFrom(b2), ['option:2'], t('ASK: Enter on the focused option clicks once (no double click)'));
  await page.evaluate(() => window.__fx.card({ other: false })); await waitAsk();
  const b3 = await logLen(); await press('Space');
  eq(await logFrom(b3), ['option:1'], t('ASK: Space picks the current option'));
  await page.evaluate(() => window.__fx.card({ other: false, options: 3 })); await waitAsk();
  const b3b = await logLen(); await press('9'); eq(await logFrom(b3b), [], t('ASK: digit beyond the item count does nothing'));
  await page.evaluate(() => window.__fx.uncard());
  // multi-select keeps the card, initial item = pressed
  await page.evaluate(() => window.__fx.card({ other: false, multi: true, pressed: 1 })); await waitAsk();
  eq(await active(), 'button[opt1]', t('ASK starts on the option with aria-pressed=true'));
  await press('Enter'); check(await chipMode() === 'ASK', t('multi-select: Enter toggles, card stays'));
  await page.evaluate(() => window.__fx.uncard());
  // INS with a draft: toast only
  await cardFresh({ other: false }, { draft: 'my draft' });
  await sleep(300);
  check(await chipMode() === 'INS' && (await toastText()).includes('質問があります'), t('INS with a draft: toast, stays INS'), { m: await chipMode(), toast: await toastText() });
  await press('Escape'); check(await chipMode() === 'ASK', t('INS Esc with a pending card -> ASK'), await chipMode());
  // INS with empty composer
  await cardFresh({ other: false }, {});
  await page.evaluate(() => { document.getElementById('composer').focus(); }); // back to INS, empty
  await page.evaluate(() => window.__fx.uncard()); await sleep(200); await page.evaluate(() => window.__fx.card({ other: false }));
  check(await waitAsk(), t('INS with an empty composer + new card -> ASK'));
  // other textarea: last item, INS inside the card, Esc back to the last option
  await cardFresh({ other: true });
  await waitAsk();
  await press('G'); check(await chipMode() === 'INS' && (await active()).startsWith('textarea'), t('ASK: G -> the "Something else" textarea (INS inside the card)'), { m: await chipMode(), a: await active() });
  await press('Escape'); eq([await chipMode(), await active()], ['ASK', 'button[opt2]'], t('Esc in the card textarea -> ASK on the card item'));
  // Esc from ASK never stops a busy run
  await cardFresh({ other: false }, { busy: true }); await waitAsk();
  await press('Escape'); await press('Escape');
  check(!(await log()).includes('stop') && await chipMode() === 'NOR', t('Esc from ASK (busy) never stops the run'), await log());

  // 7b. new markup: the card inside the transcript's last message ([data-question-card-slot]); suggestion chips are not a card
  await cardFresh({ other: true, where: 'transcript' });
  check(await waitAsk(), t('new markup: card in the transcript slot while NOR -> ASK'));
  check(await active() === 'button[opt0]', t('new markup: ASK starts on option 1'), await active());
  for (const [k, a] of [['j', 'button[opt1]'], ['j', 'button[opt2]'], ['j', 'textarea'], ['k', 'button[opt1]']]) {
    await press(k); const got = await active();
    const ta = got.startsWith('textarea');
    check((a === 'textarea' ? ta && await chipMode() === 'INS' : got === a && await chipMode() === 'ASK'), t(`new markup: ${k} -> ${a}`), { got, m: await chipMode() });
    if (ta) { await press('Escape'); } // textarea is INS: Esc back to the last option
  }
  await press('1');
  check((await logFrom(0)).includes('option:1') && await page.evaluate(() => !document.querySelector('[data-cds-option]')), t('new markup: digit 1 picks option 1'));
  await sleep(250);
  check(await chipMode() === 'NOR', t('new markup: card gone -> NOR'), await chipMode());
  await session(1); await press('Escape'); await waitMode('NOR');
  await page.evaluate(() => window.__fx.chips(true)); await sleep(300);
  check(await chipMode() === 'NOR' && await page.evaluate(() => !!document.querySelector('[data-testid="next-step-chip"]')), t('suggested next actions alone: stays NOR (not ASK)'), await chipMode());
  await setTop(0); await press('G'); await sleep(250); await press('j'); await press('j'); await sleep(100);
  check(await chipMode() === 'NOR', t('suggested next actions alone: G / j at the bottom do not enter ASK'), await chipMode());
  await session(1); await page.evaluate(() => window.__fx.chips(true)); await sleep(300);
  check(['INS', 'NOR'].includes(await chipMode()) && !(await toastText()).includes('質問'), t('suggested next actions alone: no ASK, no question toast'), { m: await chipMode(), toast: await toastText() });
  await press('Escape'); await waitMode('NOR');
  await page.evaluate(() => window.__fx.card({ other: false, where: 'transcript' }));
  check(await waitAsk(), t('chips + new-markup card: ASK'));
  check(await page.evaluate(() => document.activeElement.matches('[data-cds-option="0"]') && !!document.activeElement.closest('[data-question-card-slot]')), t('chips + new-markup card: ASK targets the question options, not the chips'), await active());
  await page.evaluate(() => { window.__fx.uncard(); window.__fx.chips(false); });
  await sleep(200);

  /* ================= 8. NOR busy: two-press stop ================= */
  await session(1, { nor: true }); await page.evaluate(() => window.__fx.busy(true)); await sleep(60);
  let bb = await logLen(); await press('Escape');
  check((await toastText()).includes('もう一度 Esc') && (await logFrom(bb)).length === 0, t('busy: first Esc -> toast, nothing stopped'), await toastText());
  await sleep(1700); bb = await logLen(); await press('Escape');
  check((await logFrom(bb)).length === 0 && (await toastText()).includes('もう一度'), t('busy: the arm expires after 1.5 s'));
  await press('Escape');
  eq((await logFrom(bb)).filter((x) => x === 'stop'), ['stop'], t('busy: second Esc within 1.5 s clicks Stop'));
  check(!(await logFrom(bb)).includes('escape'), t('busy: the page never saw the Escape'), await logFrom(bb));
  await page.evaluate(() => window.__fx.busy(false)); await sleep(60);
  bb = await logLen(); await press('Escape'); await press('Escape');
  eq(await logFrom(bb), [], t('NOR idle: Esc is consumed (nothing reaches the page)'));
  await setTop(0); await press('3'); await press('Escape'); await press('j');
  eq(await top(), 56, t('Esc clears a pending count (then j scrolls one line)'));

  /* ================= 9. popups ================= */
  await session(1, { nor: true });
  check(await chipMode() === 'NOR', t('a [data-closed] menu and the shut sidebar do not count as popups'));
  await page.evaluate(() => window.__fx.popup()); await sleep(200);
  eq(await chipMode(), 'POP', t('page popup -> POP'));
  const tp = await top(); await press('j'); eq(await top(), tp, t('POP: j does not scroll (goes to the page)'));
  check((await keysLog()).filter((k) => k === 'j').length >= 1, t('POP: j reached the page'));
  await press('D'); check((await sheetText()).includes('self-check:'), t('POP: D still dumps'));
  check((await sheetText()).includes('self-check: ok'), t('dump has "self-check: ok"'));
  await press('Escape'); check(await popupOpen(), t('Esc closes our sheet first, the popup stays'));
  await press('K'); const help = await sheetText();
  check(help.includes('先頭へ') && help.includes('C-d') && help.includes('[ASK]') && help.includes('[LST]') && help.includes('self-check:'), t('POP: K shows the help generated from the table'));
  await press('Escape'); await press('Escape', 200);
  check(!(await popupOpen()) && await chipMode() === 'NOR', t('then Esc closes the popup'), { p: await popupOpen(), m: await chipMode() });
  const eb = await logLen();
  await page.evaluate(() => window.__fx.sidebar(true)); await sleep(200);
  eq(await chipMode(), 'POP', t('open sidebar -> POP'));
  const ts = await top(); await press('j'); eq(await top(), ts, t('sidebar open: j does not scroll the transcript'));
  eq(await page.evaluate(() => document.querySelector('.dframe-nav-scroll').scrollTop), 0, t('sidebar list not scrolled either'));
  await press('Escape'); eq(await sidebarState(), 'shut', t('Esc closes the open sidebar (through its close button)'));
  check(!(await logFrom(eb)).includes('escape'), t('the page never saw that Escape'), await logFrom(eb));

  /* ================= 10. self-check ================= */
  await load(S(1)); await waitMode('INS'); await sleep(3600);
  check(!(await chipText()).includes('?'), t('self-check clean: no ? after 3.6 s'), await chipText());
  await load(S(1), { query: '?variant=noscroller' }); await waitMode('INS'); await sleep(3600);
  check((await chipText()).includes('?'), t('fixture without [data-transcript-list]: chip has ?'), await chipText());
  await press('Escape'); await press('K');
  check((await sheetText()).includes('self-check: missing scroller'), t('help shows the missing part'), (await sheetText()).split('\n')[1]);
  await press('Escape');

  /* ================= 10b. TXT mode: scrolling the K help and the D dump ================= */
  {
    const sc = () => page.evaluate(() => { const e = document.querySelector('[data-kbd] [data-kbd-scroll]'); return { t: Math.round(e.scrollTop), l: Math.round(e.scrollLeft), h: e.clientHeight, w: e.clientWidth, sh: e.scrollHeight, sw: e.scrollWidth, tag: e.tagName }; });
    await session(1, { nor: true });
    const kTop = await top();
    await press('K');
    eq(await chipMode(), 'TXT', t('K opens the help in TXT mode'));
    let a = await sc();
    check(a.tag === 'DIV' && a.sh > a.h * 2, t('help is a tall HTML list'), a);
    check(a.sw <= a.w, t('help has no horizontal overflow'), a);
    check(await page.evaluate(() => { const r = document.querySelector('[data-kbd] [data-kbd-scroll]').getBoundingClientRect(); return r.right <= innerWidth && r.left >= 0; }), t('help box inside the viewport'));
    check(await page.evaluate(() => Array.from(document.querySelectorAll('[data-kbd] [data-kbd-scroll] *')).every((e) => e.getBoundingClientRect().right <= innerWidth + 0.5)), t('no help text extends past the right edge'));
    check(await page.evaluate(() => getComputedStyle(document.querySelector('[data-kbd] [data-kbd-scroll]')).touchAction === 'pan-x pan-y'), t('help scroller has touch-action pan-x pan-y'));
    await press('j'); a = await sc();
    check(a.t > 30 && a.t < 80, t('j scrolls 3 lines'), a);
    await press('ArrowDown'); const a2 = await sc(); check(a2.t > a.t, t('ArrowDown scrolls'), a2);
    await press('k'); await press('ArrowUp'); eq((await sc()).t, 0, t('k / ArrowUp scroll back up'));
    await press('G'); a = await sc(); eq(a.t, a.sh - a.h, t('G -> end'));
    await press('g'); eq((await sc()).t, 0, t('g -> top'));
    await press('Control+d'); a = await sc(); check(Math.abs(a.t - a.h / 2) <= 1, t('C-d half screen'), a);
    await press('Control+u'); eq((await sc()).t, 0, t('C-u half screen back'));
    await press('Space'); a = await sc(); check(a.t > a.h * 0.8 && a.t <= a.h, t('Space one screen'), a);
    await press('Shift+Space'); eq((await sc()).t, 0, t('S-Space one screen back'));
    await press('Control+f'); a = await sc(); check(a.t > a.h * 0.8, t('C-f one screen'), a);
    await press('Control+b'); eq((await sc()).t, 0, t('C-b one screen back'));
    eq(await top(), kTop, t('the page behind did not scroll'));
    await press('h'); await press('l'); eq((await sc()).l, 0, t('h / l: nothing to scroll sideways in the help'));
    check((await page.evaluate(() => window.__fx.keys.slice())).filter((k) => ['j', 'G', ' '].includes(k)).length === 0, t('TXT keys never reach the page'), await keysLog());
    await page.evaluate(() => { window.__clip = ''; navigator.clipboard.writeText = async (x) => { window.__clip = x; }; });
    await press('y');
    check(await page.evaluate(() => window.__clip.includes('kbd-claude userscript') && window.__clip.includes('self-check:')), t('y copies helpText()'));
    await press('q'); check(!(await page.evaluate(() => !!document.querySelector('[data-kbd] [data-kbd-scroll]'))) && await chipMode() === 'NOR', t('q closes the help'));
    await press('K'); await press('Escape'); eq(await chipMode(), 'NOR', t('Esc closes the help'));

    await press('D');
    eq(await chipMode(), 'TXT', t('D opens the dump in TXT mode'));
    a = await sc(); check(a.tag === 'TEXTAREA' && a.sw > a.w, t('dump is a pre textarea wider than the screen'), a);
    await press('l'); const r1 = await sc(); check(r1.l > 0, t('l scrolls the dump right'), r1);
    await press('ArrowRight'); check((await sc()).l > r1.l, t('ArrowRight scrolls right'));
    await press('h'); await press('ArrowLeft'); await press('ArrowLeft'); eq((await sc()).l, 0, t('h / ArrowLeft scroll back'));
    await press('G'); a = await sc(); eq(a.t, a.sh - a.h, t('dump G -> end'));
    await press('q'); eq(await chipMode(), 'NOR', t('q closes the dump'));

    // an official full-screen dialog: report it instead of listing missing parts
    await load(S(1)); await waitMode('INS');
    await page.evaluate(() => {
      const d = document.createElement('div'); d.setAttribute('data-cds', 'Dialog'); d.setAttribute('data-cds-tall-window', '');
      d.innerHTML = '<h1>Sample title.</h1><p>Body.</p>'; document.body.appendChild(d);
      document.querySelectorAll('[data-transcript-list]').forEach((e) => e.remove());
    });
    await sleep(3600);
    check(!(await chipText()).includes('?'), t('full-screen dialog: no ? although the scroller is gone'), await chipText());
    await press('Escape'); await press('K');
    check((await sheetText()).includes('self-check: 公式の全画面表示中（Sample title.）'), t('help reports the full-screen dialog'), (await sheetText()).split('\n')[1]);
    await press('q'); await press('D');
    check((await sheetText()).includes('self-check: 公式の全画面表示中（Sample title.）') && !(await sheetText()).includes('missing'), t('dump reports the full-screen dialog'));
    await press('q');
  }

  /* ================= 11. Esc == Ctrl+[ == Cmd+. ================= */
  const KEYS = ['Escape', 'Control+BracketLeft', 'Meta+.'];
  const contexts = {
    'INS': async () => { await session(1); },
    'INS + / popup': async () => { await session(1); await press('/'); check(await popupOpen(), t('(setup) / opens the page popup in INS')); },
    'INS in card textarea': async () => { await session(1, { nor: true }); await page.evaluate(() => window.__fx.card({ other: true })); await waitAsk(); await press('G'); },
    'NOR': async () => { await session(1, { nor: true }); },
    'NOR busy, 1st press': async () => { await session(1, { nor: true }); await page.evaluate(() => window.__fx.busy(true)); await sleep(40); },
    'NOR busy, 2nd press': async () => { await session(1, { nor: true }); await page.evaluate(() => window.__fx.busy(true)); await sleep(40); await press('Escape'); },
    'ASK': async () => { await session(1, { nor: true }); await page.evaluate(() => { window.__fx.busy(true); window.__fx.card({ other: true }); }); await waitAsk(); await press('j'); },
    'LST': async () => { await session(1, { nor: true }); await press('s'); await waitMode('LST'); },
    'help sheet': async () => { await session(1, { nor: true }); await press('K'); },
    'sidebar open': async () => { await session(1, { nor: true }); await page.evaluate(() => window.__fx.sidebar(true)); await sleep(200); },
    'page popup': async () => { await session(1, { nor: true }); await page.evaluate(() => window.__fx.popup()); await sleep(200); },
  };
  const results = {};
  for (const [name, setup] of Object.entries(contexts)) {
    results[name] = [];
    for (const key of KEYS) {
      await setup();
      const base = await logLen();
      const before = await snap(base);
      await press(key, 150);
      const after = await snap(base);
      results[name].push({ key, before, after });
    }
    const [a, b, c] = results[name].map((r) => JSON.stringify(r.after));
    check(a === b && b === c, t(`Esc == Ctrl+[ == Cmd+. in ${name}`), results[name].map((r) => r.after));
    check(JSON.stringify(results[name][0].before) === JSON.stringify(results[name][1].before), t(`(same starting state in ${name})`));
  }
  const exp = (name) => results[name][0].after;
  eq([exp('INS').mode, exp('INS').active], ['NOR', 'body'], t('table: INS -> NOR'));
  eq([exp('INS + / popup').mode, exp('INS + / popup').popup, exp('INS + / popup').log], ['INS', false, ['escape']], t('table: INS + popup -> popup closed, still INS, the page saw one Escape'));
  eq([exp('INS in card textarea').mode, exp('INS in card textarea').active], ['ASK', 'button[opt2][undefined]'.replace('[undefined]', '')], t('table: card textarea -> ASK on the card item'));
  eq(exp('NOR busy, 1st press').log, [], t('table: NOR busy 1st press logs nothing'));
  eq(exp('NOR busy, 2nd press').log.filter((x) => x === 'stop').length, 1, t('table: NOR busy 2nd press stops once'));
  eq([exp('ASK').mode, exp('ASK').log.includes('stop')], ['NOR', false], t('table: ASK -> NOR, no stop'));
  eq([exp('LST').sheet, exp('help sheet').sheet], [false, false], t('table: list and help close'));
  eq([exp('sidebar open').sidebar, exp('sidebar open').log.includes('escape')], ['shut', false], t('table: sidebar closes through its button'));
  eq([exp('page popup').popup, exp('page popup').log], [false, ['escape']], t('table: page popup closes through the page Escape'));

  /* ================= 12. Enter sends, Shift+Enter newline ================= */
  {
    const brs = () => page.evaluate(() => document.querySelectorAll('#composer br').length);
    const sends = async (b) => (await logFrom(b)).filter((x) => x === 'send').length;
    const enters = () => page.evaluate(() => window.__fx.keys.filter((k) => k === 'Enter').length);
    const compose = (ev) => page.evaluate((x) => document.getElementById('composer').dispatchEvent(new CompositionEvent(x, { bubbles: true })), ev);

    await session(1); await type('hi'); let b0 = await logLen();
    await press('Enter', 100);
    eq([await sends(b0), await brs(), await composerText()], [1, 0, ''], t('Enter with text: exactly 1 send, no newline, composer cleared'));

    await session(1); await type('hi'); b0 = await logLen();
    await press('Shift+Enter', 100);
    eq([await sends(b0), await brs()], [0, 1], t('Shift+Enter: no send, one newline'));

    await session(1); b0 = await logLen(); let e0 = await enters();
    await press('Enter', 100);
    eq([await sends(b0), await brs(), (await enters()) - e0], [0, 0, 0], t('empty composer, Enter: no send, no newline (consumed)'));

    await session(1); await press('/'); check(await popupOpen(), t('(setup) / popup open')); e0 = await enters(); b0 = await logLen();
    await press('Enter', 100);
    eq([await sends(b0), (await enters()) - e0], [0, 1], t('page popup open, Enter: passed to the page'));

    await session(1); await type('hi'); await page.evaluate(() => window.__fx.busy(true)); await sleep(60);
    e0 = await enters(); b0 = await logLen(); const br0 = await brs();
    await press('Enter', 100);
    eq([await sends(b0), (await enters()) - e0, (await brs()) - br0], [0, 1, 1], t('busy (no Send button), Enter: passed to the page'));

    await session(1, { nor: true }); await page.evaluate(() => window.__fx.card({ other: true })); await waitAsk(); await press('G');
    check((await active()).startsWith('textarea'), t('(setup) card textarea focused'), await active());
    e0 = await enters(); b0 = await logLen();
    await press('Enter', 100);
    eq([await sends(b0), (await enters()) - e0], [0, 1], t('card "Something else" textarea, Enter: passed to the page'));

    await session(1); await type('hi'); b0 = await logLen();
    await compose('compositionstart'); await compose('compositionend'); await press('Enter', 20);
    eq(await sends(b0), 0, t('Enter within 80 ms after compositionend: no send'));
    await sleep(200); await press('Enter', 100);
    eq(await sends(b0), 1, t('Enter 200 ms after compositionend: send'));

    for (const k of ['Control+Enter', 'Meta+Enter']) {
      await session(1); await type('hi'); b0 = await logLen(); e0 = await enters();
      await press(k, 100);
      eq([await sends(b0), (await enters()) - e0], [0, 1], t(`${k}: passed to the page, no send`));
    }

    await session(1, { nor: true }); await press('K');
    check((await sheetText()).includes('Enter で送信（Shift+Enter は改行）'), t('K help lists the Enter row'));
    await press('Escape');
  }


  /* ================= 13. s / r ordered by latest activity (kbd-claude.activity) ================= */
  {
    const order = async () => (await listRows()).map((r) => /Sample session (\d)/.exec(r)[1]);
    const status = (id, st) => page.evaluate((x) => window.__fx.status(x[0], x[1]), [id, st]);
    const activity = () => page.evaluate(() => JSON.parse(localStorage.getItem('kbd-claude.activity') || '{}'));
    const openS = async () => { await press('s'); await waitMode('LST'); };

    await session(1, { nor: true });
    await openS();
    let o = await order();
    eq([o[0], o.slice(1, 5)], ['1', ['2', '3', '4', '5']], t('order: current (visited) first, then the sessions that were live at load, then the rest'));
    check(o.slice(5).sort().join('') === '678', t('order: sessions without a record last'), o);
    await press('Escape');
    await status('session_S07', 'running'); await sleep(300);
    await openS(); o = await order();
    eq(o[0], '7', t('order: a session that became Running is now the newest'));
    await press('Escape');
    await status('session_S06', 'unread'); await sleep(300);
    await status('session_S07', ''); await sleep(300);
    await openS(); o = await order();
    eq(o.slice(0, 2), ['6', '7'], t('order: Unread later is newer; going back to no status does not stamp'));
    await press('Escape');
    // sending from a session stamps it
    await status('session_S08', 'running'); await sleep(300);
    await press('i'); await type('hi'); await press('Enter', 150); await press('Escape');
    await openS(); o = await order();
    eq(o[0], '1', t('order: sending a message from the current session makes it the newest'), o);
    await press('Escape');
    // visiting stamps; a pinned session stays first
    await seed(['S05'], { n: 4 });
    await sleep(200);
    await openS(); o = await order();
    eq([o[0], o[1]], ['5', '4'], t('order: pins stay first (★), the visited session leads the rest'), o);
    // open list refreshes live and the cursor stays on the same session
    await press('j'); await press('j'); await press('j');
    const titleAt = async () => /Sample session \d/.exec((await listRows())[await listCursor()])[0];
    const curBefore = await titleAt();
    await status('session_S07', 'running');
    check(await waitFor(() => /Sample session 7/.test(document.querySelector('[data-kbd-row]')?.parentElement?.children[1]?.textContent || ''), null, 1500), t('live: the open s list re-orders within ~1 s (Running S07 moved to the top of the others)'), await order());
    const curAfter = await titleAt();
    check(curAfter === curBefore, t('live: the cursor stays on the same session'), [curBefore, curAfter]);
    eq(await chipMode(), 'LST', t('live: still in the list'));
    await press('Escape');
    // r list refreshes too
    await session(1, { nor: true });
    await press('r'); await waitMode('LST');
    const n0 = (await listRows()).length;
    await page.evaluate(() => window.__fx.waiting(['session_S02', 'session_S05', 'session_S06']));
    check(await waitFor((n) => document.querySelectorAll('[data-kbd-row]').length === n + 1, n0, 1500), t('live: the open r list gains the new waiting session'), await listRows());
    await press('Escape');
    // record: capped at 300, path-only
    await page.evaluate(() => { const a = {}; for (let i = 1; i <= 320; i++) a['/code/session_OLD' + i] = i; localStorage.setItem('kbd-claude.activity', JSON.stringify(a)); });
    await status('session_S06', 'running'); await sleep(300);
    const act = await activity();
    const keys = Object.keys(act);
    check(keys.length === 300 && keys.every((k) => /^\/code\/session_[A-Za-z0-9_]+$/.test(k)) && Object.values(act).every((v) => typeof v === 'number'), t('record: capped at 300, paths and numbers only'), keys.length);
    check(!('/code/session_OLD1' in act) && '/code/session_OLD320' in act && '/code/session_S06' in act, t('record: the oldest are dropped, the newest kept'));
    check(!JSON.stringify(act).includes('Sample'), t('record: no titles'));
    await session(1, { nor: true, keep: true });
    await press('K');
    check((await sheetText()).includes('C-h / C-j / C-k / C-l'), t('help mentions the Ctrl+h/j/k/l aliases'));
    await press('Escape');
  }

  /* ================= 14. Ctrl+h/j/k/l = left/down/up/right ================= */
  {
    const pagekeys = () => page.evaluate(() => window.__fx.keys.filter((k) => k !== 'Control' && k !== 'Shift'));
    const caret = () => page.evaluate(() => { const ed = document.activeElement; if (ed.id === 'composer') { const s = getSelection(); const r = document.createRange(); r.selectNodeContents(ed); r.setEnd(s.anchorNode, s.anchorOffset); return r.toString().length; } return ed.selectionStart; });
    const scrollTop = () => page.evaluate(() => document.querySelector('[data-kbd] [data-kbd-scroll]').scrollTop);

    // NOR: like j/k and h/l
    await seed(['S05', 'S01', 'S03'], { n: 1 }); await setTop(0);
    await press('Control+j'); const a1 = await top(); await press('Control+j'); const a2 = await top(); await press('Control+k');
    eq([a1, a2, await top()], [56, 112, 56], t('NOR: C-j / C-k scroll like j / k'));
    await press('Control+d'); const d1 = await top(); await press('Control+u');
    check(d1 > 56 + 100 && Math.abs((await top()) - 56) < 2, t('NOR: C-d / C-u still half pages'), [d1, await top()]);
    await press('Control+l'); await arrive(S(3)); eq(await path(), S(3), t('NOR: C-l = next pin'));
    await press('Escape'); await press('Control+h'); await arrive(S(1)); eq(await path(), S(1), t('NOR: C-h = previous pin'));
    await press('Escape'); await press('Control+w'); await press('w'); await arrive(S(3)); eq(await path(), S(3), t('NOR: C-w w chord still works'));
    check(!(await pagekeys()).some((k) => 'hjkl'.includes(k) && k.length === 1), t('NOR: the page never saw h/j/k/l'), await pagekeys());
    // LST
    await press('Escape'); await press('s'); await waitMode('LST'); const c0 = await listCursor();
    await press('Control+j'); const c1 = await listCursor(); await press('Control+k');
    eq([c1, await listCursor()], [c0 + 1, c0], t('LST: C-j / C-k move the cursor'));
    await press('Escape');
    // TXT
    await press('K'); await waitMode('TXT'); await press('Control+j'); const t1 = await scrollTop(); await press('Control+k');
    check(t1 > 0 && (await scrollTop()) === 0, t('TXT: C-j / C-k scroll the sheet'), t1);
    await press('Escape');
    // ASK
    await session(1, { nor: true }); await page.evaluate(() => window.__fx.card({ options: 3, other: true })); await waitAsk();
    await press('Control+j'); const s1 = await sel(); await press('Control+k');
    eq([s1, await sel()], [['1'], ['0']], t('ASK: C-j / C-k move between options'));
    // composer caret
    await session(1);
    await page.evaluate(() => { const ed = document.getElementById('composer'); ed.innerHTML = '<p>abc</p><p>def</p>'; ed.dispatchEvent(new Event('input')); const s = getSelection(); s.selectAllChildren(ed); s.collapseToEnd(); });
    const txt = await composerText(); const k0 = await pagekeys();
    const seq = [];
    for (const k of ['Control+h', 'Control+l', 'Control+k', 'Control+j']) { await press(k); seq.push(await caret()); }
    eq([txt, seq, await composerText()], ['abcdef', [5, 6, 3, 6], 'abcdef'], t('INS composer: C-h/C-l one character, C-k/C-j one line, text unchanged'));
    eq((await pagekeys()).length, k0.length, t('INS composer: the page did not see the keys'));
    await press('Control+h'); await press('Control+h');
    eq([await caret(), await composerText()], [4, 'abcdef'], t('INS composer: repeated C-h walks left (no deletion)'));
    // card textarea
    await session(1, { nor: true }); await page.evaluate(() => window.__fx.card({ other: true })); await waitAsk(); await press('G');
    await type('ab'); await press('Enter'); await type('cd');
    const ta = [];
    for (const k of ['Control+h', 'Control+k', 'Control+j', 'Control+l']) { await press(k); ta.push(await caret()); }
    eq([ta, await page.evaluate(() => document.activeElement.value)], [[4, 1, 4, 5], 'ab\ncd'], t('INS card textarea: C-h/C-k/C-j/C-l move the caret, value unchanged'));
    // POP
    await session(1); await press('/'); check(await popupOpen(), t('(setup) / popup open'));
    let k1 = (await pagekeys()).length; let tp = await composerText();
    await press('Control+j'); await press('Control+k'); await press('Control+l'); await press('Control+h');
    eq([(await pagekeys()).slice(k1), await composerText()], [['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'], tp], t('POP (menu over the composer): C-j/C-k/C-l/C-h arrive as arrow keys'));
    await press('Escape'); await session(1, { nor: true }); await page.evaluate(() => window.__fx.popup()); await waitMode('POP');
    k1 = (await pagekeys()).length; const tp0 = await top();
    await press('Control+j');
    eq([(await pagekeys()).slice(k1), await top()], [['ArrowDown'], tp0], t('POP: C-j sends ArrowDown to the popup and does not scroll'));
    await press('Escape');
    // Ctrl+Shift+J is not ours
    await session(1, { nor: true }); k1 = (await pagekeys()).length; await press('Control+Shift+J');
    eq((await pagekeys()).length - k1, 1, t('C-S-j is left to the page'));
  }

  /* ================= chat pages (/new): the chat-input composer ================= */
  {
    await page.goto('https://claude.ai/new'); await sleep(600);
    if (await chipMode() === 'INS') await press('Escape');
    await page.evaluate(() => document.activeElement?.blur?.()); await sleep(100);
    check(await chipMode() === 'NOR', t('/new: NOR before i'), await chipMode());
    await press('i'); await waitMode('INS');
    eq(await page.evaluate(() => document.activeElement?.id), 'chat-box', t('/new: i focuses the chat-input composer (not the hidden decoy)'));
    await page.keyboard.type('hello'); await sleep(50);
    await press('Escape');
    check(await chipMode() === 'NOR' && (await page.textContent('#chat-box')) === 'hello', t('/new: Esc -> NOR, the text stays'), { m: await chipMode() });
  }

  await context.close();
  check(errors.length === 0, t('0 console errors / page errors'), errors);
}

await Promise.all([run(390, 844), run(430, 932)]);
await browser.close();
console.log(`\n${ok}/${ok + ng} passed (${((ok / (ok + ng)) * 100).toFixed(1)}%)`);
process.exit(ng ? 1 : 0);
