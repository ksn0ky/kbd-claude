// `/` filter in the list sheets (LST) against fixture-code.html with neutral titles.
// Run: npm run build && node test/filter.mjs   (BUILD=<file> runs it against another build)
import { loadPlaywright } from './lib.mjs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const script = readFileSync(process.env.BUILD || join(here, '..', 'dist', 'kbd-claude.user.js'), 'utf8');
const TITLES = { 1: 'Alpha notes', 2: 'beta plan', 3: '日本語のメモ', 4: 'Gamma alpha', 5: 'ALPHA two' };
let html = readFileSync(join(here, 'fixture-code.html'), 'utf8');
for (const [n, t] of Object.entries(TITLES)) html = html.replace(`title: 'Sample session ${n}'`, `title: '${t}'`);

let ok = 0, ng = 0;
const check = (cond, name, extra = '') => { if (cond) { ok++; console.log('ok  ', name); } else { ng++; console.log('FAIL', name, extra === '' ? '' : '=> ' + JSON.stringify(extra)); } };
const eq = (got, want, name) => check(JSON.stringify(got) === JSON.stringify(want), name, { got, want });

const { chromium } = loadPlaywright();
const browser = await chromium.launch();
const S = (n) => `/code/session_S0${n}`;

async function run(w, h) {
  const t = (s) => `${w}x${h} ${s}`;
  const context = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await context.route('https://claude.ai/**', (r) => (r.request().resourceType() === 'document'
    ? r.fulfill({ contentType: 'text/html', body: html }) : r.fulfill({ status: 204, body: '' })));
  await context.addInitScript({ content: script });

  const sleep = (ms) => page.waitForTimeout(ms);
  const press = async (k, ms = 40) => { await page.keyboard.press(k); await sleep(ms); };
  const typ = async (s) => { await page.keyboard.type(s); await sleep(60); };
  const chipMode = () => page.evaluate(() => document.querySelector('[data-kbd][data-mode]')?.dataset.mode);
  const waitMode = async (m, ms = 4000) => { try { await page.waitForFunction((x) => document.querySelector('[data-kbd][data-mode]')?.dataset.mode === x, m, { timeout: ms }); return true; } catch { return false; } };
  const arrive = async (p) => { try { await page.waitForFunction((x) => location.pathname === x, p, { timeout: 3000 }); return true; } catch { return false; } };
  const path = () => page.evaluate(() => location.pathname);
  const rows = () => page.evaluate(() => Array.from(document.querySelectorAll('[data-kbd-row]')).map((r) => r.textContent));
  const titles = async () => (await rows()).map((r) => r.replace(/^\d?[★?…•!]*/, '').replace(/現在$/, '').trim());
  const cursor = () => page.evaluate(() => Array.from(document.querySelectorAll('[data-kbd-row]')).findIndex((r) => r.getAttribute('aria-current') === 'true'));
  const field = () => page.evaluate(() => { const i = document.querySelector('input[data-kbd-filter]'); return i ? { shown: i.parentElement.style.display !== 'none', value: i.value, focus: document.activeElement === i, fs: parseFloat(getComputedStyle(i).fontSize), bar: i.parentElement.textContent } : { shown: false, value: '', focus: false, fs: 0, bar: 'NO FIELD' }; });
  const none = () => page.evaluate(() => /一致なし/.test(document.body.textContent));
  const sheetOpen = () => page.evaluate(() => !!document.querySelector('[data-kbd-row]') || /一致なし/.test(document.body.textContent) && !!document.querySelector('input[data-kbd-filter]'));
  async function session(n) {
    try { await page.evaluate(() => localStorage.clear()); } catch { /* about:blank */ }
    await page.goto('https://claude.ai' + S(n));
    await page.waitForFunction(() => window.__fx && document.querySelector('[data-kbd][data-mode]'));
    await waitMode('INS'); await press('Escape'); await waitMode('NOR');
  }
  const openS = async (n = 3) => { await session(n); await press('s'); await waitMode('LST'); };

  /* ---- s list: open, type, narrow ---- */
  await openS();
  const base = await titles();
  check(base.length === 8 && base.includes('日本語のメモ') && base.includes('Alpha notes'), t('(setup) s list has the neutral titles'), base);
  const fh = await field();
  check(!fh.shown && fh.value === '' && !fh.focus && fh.fs >= 16, t('before /: field hidden'), fh);
  await press('/');
  const f0 = await field();
  check(f0.shown && f0.focus && f0.bar === '/' && f0.fs >= 16, t('/ opens the filter field, focused, "/" prefix, font-size >= 16px (no iOS zoom)'), f0);
  eq(await chipMode(), 'LST', t('field focus: still LST, not INS (not the composer)'));
  eq((await titles()), base, t('/ itself is not typed into the field'));
  await typ('alp');
  const exp = base.filter((x) => x.toLowerCase().includes('alp'));
  const pre = exp.filter((x) => x.toLowerCase().startsWith('alp')).concat(exp.filter((x) => !x.toLowerCase().startsWith('alp')));
  eq(await titles(), pre, t('typing "alp" narrows live: case-insensitive, prefix matches first, else list order'));
  check(pre.length === 3 && pre[2] === 'Gamma alpha', t('(setup) 3 matches, "Gamma alpha" last (not a prefix)'), pre);
  eq(await cursor(), 0, t('cursor on the first match'));
  eq((await field()).value, 'alp', t('field shows the text'));
  // plain letters go into the field, not j/k/p/q
  await typ('jkpq');
  eq([(await field()).value, await chipMode(), await none()], ['alpjkpq', 'LST', true], t('letters j k p q are typed into the field (list stays, no match)'));
  eq(await rows(), [], t('no match: no rows'));
  check(await none(), t('no match: 「一致なし」 line'));
  const p0 = await path();
  await press('Enter');
  eq([await path(), await chipMode()], [p0, 'LST'], t('no match: Enter does nothing'));
  for (let i = 0; i < 4; i++) await press('Backspace');
  eq((await field()).value, 'alp', t('Backspace edits the field'));
  eq(await titles(), pre, t('rows come back'));
  // case-insensitive uppercase text, 日本語 title
  for (let i = 0; i < 3; i++) await press('Backspace');
  await typ('BETA');
  eq(await titles(), ['beta plan'], t('"BETA" matches "beta plan" case-insensitively'));
  // Enter opens the first match
  await press('Enter');
  check(await arrive(S(2)), t('Enter opens the first match (URL changed)'), await path());
  eq(await chipMode() !== 'LST', true, t('list closed after Enter'));

  /* ---- ArrowDown + Enter, C-n / C-p / C-j / C-k ---- */
  for (const [keys, want, label] of [[['ArrowDown'], 1, 'ArrowDown'], [['Control+n'], 1, 'C-n'], [['Control+j'], 1, 'C-j'], [['ArrowDown', 'ArrowDown', 'ArrowUp'], 1, 'Down Down Up'], [['Control+n', 'Control+n', 'Control+p'], 1, 'C-n C-n C-p'], [['Control+j', 'Control+j', 'Control+k'], 1, 'C-j C-j C-k']]) {
    await openS(); await press('/'); await typ('alp');
    const before = await rows();
    for (const k of keys) await press(k);
    eq([await cursor(), (await field()).focus, (await field()).value], [want, true, 'alp'], t(`field: ${label} moves the cursor to ${want}, focus stays`));
    await press('Enter');
    const dest = S(Number(/(\d)/.exec(Object.entries(TITLES).find(([, v]) => before[want].includes(v))?.[0] || '0')[1]));
    check(await arrive(dest), t(`field: ${label} then Enter opens the match under the cursor`), { dest, now: await path(), row: before[want] });
  }
  await openS(); await press('/'); await typ('alp');
  await press('ArrowDown'); await press('ArrowDown'); await press('ArrowDown');
  eq(await cursor(), 2, t('field: the cursor stops at the last match'));
  await press('ArrowUp'); await press('ArrowUp'); await press('ArrowUp');
  eq(await cursor(), 0, t('field: the cursor stops at the first match'));

  /* ---- Esc order ---- */
  await press('Escape');
  eq([(await field()), await chipMode()].map((x) => (typeof x === 'string' ? x : [x.shown, x.focus, x.value])), [[true, false, 'alp'], 'LST'], t('Esc 1: leaves the field, the filter stays (field shown, text kept), list open'));
  eq(await titles(), pre, t('Esc 1: rows stay filtered'));
  // j/k/digits/g/G on the filtered rows
  await press('j'); eq(await cursor(), 1, t('after leaving: j moves on the filtered rows'));
  await press('G'); eq(await cursor(), 2, t('after leaving: G -> last filtered row'));
  await press('k'); eq(await cursor(), 1, t('after leaving: k'));
  await press('g'); eq(await cursor(), 0, t('after leaving: g'));
  await press('j'); await press('Enter');
  const second = pre[1];
  const n2 = Object.entries(TITLES).find(([, v]) => v === second)[0];
  check(await arrive(S(n2)), t('after leaving: j then Enter opens the second filtered row'), await path());
  // digits and p on filtered rows
  await openS(); await press('/'); await typ('alp'); await press('Escape');
  await press('3');
  const n3 = Object.entries(TITLES).find(([, v]) => v === pre[2])[0];
  check(await arrive(S(n3)), t('after leaving: digit 3 picks the third filtered row (digit labels restart at 1)'), await path());
  await openS(); await press('/'); await typ('gamma'); await press('Escape');
  await press('p'); await sleep(500);
  const pinned = await page.evaluate(() => Array.from(document.querySelectorAll('[data-testid="sidebar-pinned"] a[data-row-main-button]')).map((a) => a.getAttribute('href')));
  check(pinned.includes(S(4)) && (await rows()).length === 1 && (await rows())[0].includes('★'), t('after leaving: p pins the filtered row (still filtered, star shown)'), { pinned, rows: await rows() });
  await press('p'); await sleep(500);
  await press('Escape'); // clears the filter
  eq([(await field()).shown, (await rows()).length, await chipMode()], [false, 8, 'LST'], t('Esc 2: clears the filter (field gone, all 8 rows), list open'));
  await press('Escape');
  check(await chipMode() !== 'LST', t('Esc 3: closes the list'));

  // Ctrl+[ and Cmd+. do the same
  for (const esc of ['Control+BracketLeft', 'Meta+.']) {
    await openS(); await press('/'); await typ('alp');
    await press(esc); const a = await field();
    await press(esc); const b = await field();
    await press(esc);
    eq([[a.shown, a.focus, a.value], [b.shown, b.value, (await rows()).length === 0 && await chipMode() === 'LST'], await chipMode() !== 'LST'], [[true, false, 'alp'], [false, '', false], true], t(`${esc}: same three steps as Esc`));
  }
  // an empty field: Esc leaves it and hides it; the next Esc closes
  await openS(); await press('/'); await press('Escape');
  eq([(await field()).shown, await chipMode()], [false, 'LST'], t('empty field: Esc leaves and hides it'));
  await press('Escape'); check(await chipMode() !== 'LST', t('empty field: the next Esc closes'));
  // Backspace on an empty field leaves it
  await openS(); const c0 = await cursor(); await press('/'); await press('Backspace');
  eq([await field(), await chipMode()].map((x) => (typeof x === 'string' ? x : [x.shown, x.focus])), [[false, false], 'LST'], t('Backspace in an empty field leaves it'));
  await press('j'); eq(await cursor(), c0 + 1, t('(after Backspace-leave) j works as a list key'));
  await press('Escape');
  // typed then deleted back to empty: Backspace once more leaves; with text it does not
  await openS(); await press('/'); await typ('a'); await press('Backspace');
  eq([(await field()).focus, (await field()).value], [true, ''], t('Backspace that empties the field keeps the focus'));
  await press('Backspace'); eq((await field()).focus, false, t('the next Backspace (empty) leaves'));
  await press('Escape');

  /* ---- '/' again keeps the text; re-enter, edit ---- */
  await openS(); await press('/'); await typ('alp'); await press('Escape');
  await press('/'); await typ('h');
  eq([(await field()).value, (await field()).focus], ['alph', true], t('/ again re-enters the field with the text kept'));
  await press('Escape'); await press('Escape'); await press('Escape');

  /* ---- Japanese / IME ---- */
  await openS(); await press('/');
  await page.keyboard.insertText('日本'); await sleep(80);
  eq(await titles(), ['日本語のメモ'], t('IME: insertText "日本" filters (Japanese title)'));
  // composition events: simulate a composing session with real events
  await page.evaluate(() => { const i = document.querySelector('input[data-kbd-filter]'); i.value = ''; i.dispatchEvent(new InputEvent('input', { bubbles: true })); });
  await sleep(60);
  eq((await rows()).length, 8, t('(setup) emptied via input event: all rows back'));
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: 'にほん', selectionStart: 3, selectionEnd: 3 }); await sleep(80);
  eq([(await field()).value, await chipMode()], ['にほん', 'LST'], t('IME: composing text is in the field (no list key fired)'));
  await cdp.send('Input.insertText', { text: '日本' }); await sleep(80);
  eq(await titles(), ['日本語のメモ'], t('IME: committed text filters'));
  await press('Enter');
  check(await arrive(S(3)), t('IME: Enter opens the Japanese match'), await path());
  // Japanese typed letters never act as list keys while the field has focus: tested above with jkpq

  /* ---- r list ---- */
  await session(1); await press('r'); await waitMode('LST');
  const rr = await titles();
  check(rr.length === 2, t('(setup) r list: 2 waiting sessions'), rr);
  await press('/'); eq((await field()).focus, true, t('r list: / opens the field'));
  await typ('BETA');
  eq(await titles(), ['beta plan'], t('r list: the filter works'));
  await press('Escape'); await press('Escape');
  eq([(await field()).shown, (await rows()).length, await chipMode()], [false, 2, 'LST'], t('r list: Esc, Esc -> filter cleared, still open'));
  await press('/'); await typ('zzz');
  check(await none(), t('r list: 「一致なし」'));
  await press('Escape'); await press('Escape'); await press('Escape');
  check(await chipMode() !== 'LST', t('r list: 3 Esc closes'));

  /* ---- keys the page / table must not see while typing ---- */
  await openS(); await press('/');
  const k0 = await page.evaluate(() => window.__fx.keys.length);
  await typ('D K U s r');
  eq([(await field()).value, await chipMode(), await page.evaluate(() => window.__fx.keys.length - 0)], ['D K U s r', 'LST', k0], t('field: D / K / U / s / r are text (no dump, help, list switch), the page sees no key'));
  await press('Escape'); await press('Escape'); await press('Escape');

  /* ---- outside the list '/' is untouched ---- */
  await session(1);
  await press('/');
  check(await chipMode() !== 'LST', t('NOR: / does not open a list'));

  /* ---- composer guard: our field is neither the composer nor INS ---- */
  await openS(); await press('/'); await typ('x');
  eq(await page.evaluate(() => document.activeElement?.closest('[data-kbd]') !== null && document.querySelector('[data-kbd][data-mode]').dataset.mode), 'LST', t('our field focused: mode LST'));
  await press('Escape'); await press('Escape'); await press('Escape');
  // the K help lists the filter
  await session(1); await press('K'); await waitMode('TXT');
  const help = await page.evaluate(() => document.body.innerText);
  check(help.includes('絞り込み') && help.includes('C-n'), t('K help documents the filter keys'));
  await press('Escape');

  await context.close();
  check(errors.length === 0, t('0 console errors / page errors'), errors);
}

// an aborted run (e.g. a build without the feature) counts as a failure, never as a silent pass
await Promise.all([run(390, 844), run(430, 932)].map((p) => p.catch((e) => check(false, 'run aborted', String(e).split('\n')[0]))));
await browser.close();
console.log(`\n${ok}/${ok + ng} passed (${((ok / (ok + ng)) * 100).toFixed(1)}%)`);
process.exit(ng ? 1 : 0);
