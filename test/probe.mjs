// Keyboard-only checks of the v0 userscript on a generic look-alike page (390x844 and 430x932).
// Run: npm run build:userscript && node userscript/test/probe.mjs
import { loadPlaywright } from './lib.mjs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const script = readFileSync(join(here, '..', 'dist', 'kbd-claude.user.js'), 'utf8');
const fixture = 'file://' + join(here, 'fixture-v0.html');

let ok = 0, ng = 0;
const check = (cond, name) => { if (cond) { ok++; console.log('ok  ', name); } else { ng++; console.log('FAIL', name); } };

const { chromium } = loadPlaywright();
const browser = await chromium.launch();
for (const [w, h] of [[390, 844], [430, 932]]) {
  const tag = `${w}x${h}`;
  const page = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript({ content: script }); // like @run-at document-start
  await page.goto(fixture);
  const bannerMeta = () => page.evaluate(() => document.querySelectorAll('meta[name="apple-itunes-app"]').length);
  check(await bannerMeta() === 0, `${tag} app banner meta removed while parsing`);
  await page.evaluate(() => { const m = document.createElement('meta'); m.name = 'apple-itunes-app'; m.content = 'app-id=2'; document.head.appendChild(m); });
  await page.waitForTimeout(30);
  check(await bannerMeta() === 0, `${tag} app banner meta re-added later is removed too`);

  // Universal Links banner: the URL keeps #no_universal_links, also after the page's own navigation.
  const loc = () => page.evaluate(() => ({ hash: location.hash, search: location.search, n: history.length, state: history.state }));
  check((await loc()).hash === '#no_universal_links', `${tag} #no_universal_links added on load`);
  const n0 = (await loc()).n;
  await page.evaluate(() => history.pushState({ a: 1 }, '', '?x=1'));
  await page.waitForTimeout(500);
  const l1 = await loc();
  check(l1.hash === '#no_universal_links' && l1.search === '?x=1', `${tag} #no_universal_links re-added after pushState`);
  check(l1.state && l1.state.a === 1, `${tag} history.state kept`);
  check(l1.n === n0 + 1, `${tag} no extra history entries (${l1.n - n0} added by the page's push only)`);
  const chipMode = () => page.evaluate(() => document.querySelector('[data-kbd][data-mode]')?.dataset.mode);
  const top = () => page.evaluate(() => document.getElementById('scroll').scrollTop);
  const max = () => page.evaluate(() => { const s = document.getElementById('scroll'); return s.scrollHeight - s.clientHeight; });

  check(await chipMode() === 'NOR', `${tag} starts in NOR`);

  // INS <-> NOR, Esc and Ctrl+[ identical; the draft stays; the page never sees our Esc.
  for (const key of ['Escape', 'Control+BracketLeft']) {
    await page.click('#composer');
    check(await chipMode() === 'INS', `${tag} focus composer -> INS (${key})`);
    const before = await page.evaluate(() => window.pageEsc);
    await page.keyboard.press(key);
    check(await page.evaluate(() => document.activeElement === document.body), `${tag} ${key} blurs the composer`);
    check(await chipMode() === 'NOR', `${tag} ${key} -> NOR`);
    check(await page.evaluate(() => window.pageEsc) === before, `${tag} ${key} in INS is not passed to the page`);
    check((await page.textContent('#composer')).includes('下書き'), `${tag} draft kept after ${key}`);
  }

  // Mode frame: a full-screen coloured frame that follows the mode and never takes a tap.
  const frameState = () => page.evaluate(() => {
    const f = document.querySelector('[data-kbd-frame]'); const c = document.querySelector('[data-kbd][data-mode]');
    if (!f) return null;
    const r = f.getBoundingClientRect(), cs = getComputedStyle(f);
    const hit = document.elementFromPoint(1, Math.round(innerHeight / 2));
    return { mode: f.dataset.frameMode, chip: c?.dataset.mode, shadow: cs.boxShadow, chipBg: c ? getComputedStyle(c).backgroundColor : '',
      pe: cs.pointerEvents, full: r.left === 0 && r.top === 0 && Math.round(r.width) === innerWidth && Math.round(r.height) === innerHeight,
      hitOurs: !!hit?.closest('[data-kbd-frame]') };
  });
  const fNor = await frameState();
  check(fNor && fNor.mode === 'NOR' && fNor.chip === 'NOR', `${tag} frame shows NOR`);
  check(fNor && fNor.full && fNor.pe === 'none' && !fNor.hitOurs, `${tag} frame covers the screen, pointer-events none, taps pass through`);
  check(fNor && fNor.shadow.includes(fNor.chipBg) && /inset/.test(fNor.shadow), `${tag} frame colour = chip colour (${fNor && fNor.shadow})`);
  await page.click('#composer');
  const fIns = await frameState();
  check(fIns && fIns.mode === 'INS' && fIns.shadow !== fNor.shadow, `${tag} frame switches colour to INS on focus`);
  await page.keyboard.press('Escape');
  check((await frameState())?.mode === 'NOR', `${tag} frame back to NOR after Esc`);

  // Scrolling in NOR.
  await page.keyboard.press('G');
  check(Math.abs((await top()) - (await max())) <= 1, `${tag} G -> bottom`);
  await page.keyboard.press('g');
  check(await top() === 0, `${tag} g -> top`);
  await page.keyboard.press('j');
  check(await top() === 56, `${tag} j -> +1 line`);
  await page.keyboard.press('ArrowDown');
  check(await top() === 112, `${tag} ArrowDown -> +1 line`);
  await page.keyboard.press('k');
  check(await top() === 56, `${tag} k -> -1 line`);
  const ch = await page.evaluate(() => document.getElementById('scroll').clientHeight);
  await page.keyboard.press('Control+d');
  check(Math.abs((await top()) - (56 + ch / 2)) <= 1, `${tag} C-d -> +half page`);
  await page.keyboard.press('Control+u');
  check(Math.abs((await top()) - 56) <= 1, `${tag} C-u -> -half page`);
  check(!(await page.evaluate(() => window.pageKeys.includes('j'))), `${tag} handled keys are not passed to the page`);

  // Unbound keys pass through untouched.
  await page.keyboard.press('x');
  check(await page.evaluate(() => window.pageKeys.includes('x')), `${tag} unbound key reaches the page`);

  // Esc in NOR is consumed (spec 5): the page binds Escape to Stop, a stray Esc must never reach it. Same for Ctrl+[.
  let n = await page.evaluate(() => window.pageEsc);
  await page.keyboard.press('Escape');
  check(await page.evaluate(() => window.pageEsc) === n, `${tag} Esc in NOR is consumed, not passed to the page`);
  await page.keyboard.press('Control+BracketLeft');
  check(await page.evaluate(() => window.pageEsc) === n, `${tag} Ctrl+[ in NOR is consumed too`);

  // An open page menu owns the keys: j does not scroll, Esc closes the menu.
  await page.click('#menuBtn');
  await page.evaluate(() => document.activeElement.blur());
  const t0 = await top();
  await page.keyboard.press('j');
  check(await top() === t0, `${tag} j ignored while a page menu is open`);
  await page.keyboard.press('Control+BracketLeft');
  check(await page.evaluate(() => document.getElementById('menu').hidden), `${tag} Ctrl+[ closes the page menu`);

  // i / a / o -> composer, caret at the end.
  for (const k of ['i', 'a', 'o']) {
    await page.evaluate(() => document.activeElement.blur && document.activeElement.blur());
    await page.keyboard.press(k);
    check(await chipMode() === 'INS', `${tag} ${k} -> INS`);
    await page.keyboard.press('Escape');
  }
  await page.keyboard.press('i');
  await page.keyboard.type('X');
  check((await page.textContent('#composer')).endsWith('下書きX'), `${tag} caret placed at the end of the draft`);
  await page.keyboard.press('Escape');

  // K key list, D dump.
  await page.keyboard.press('K');
  const help = await page.evaluate(() => document.querySelector('[data-kbd] textarea')?.value || document.querySelector('[data-kbd] [data-kbd-scroll]')?.innerText || '');
  check(help.includes('先頭へ') && help.includes('C-d'), `${tag} K shows the key list from the table`);
  await page.keyboard.press('Escape');
  check(!(await page.evaluate(() => !!document.querySelector('[data-kbd] textarea'))), `${tag} Esc closes the sheet`);

  const t1 = Date.now();
  await page.keyboard.press('D');
  const dump = await page.evaluate(() => document.querySelector('[data-kbd] textarea')?.value || '');
  const ms = Date.now() - t1;
  check(dump.includes('## tree') && dump.includes('chosen scroller: div#scroll'), `${tag} D dumps (scroller found)`);
  check(dump.includes('chosen composer: div#composer'), `${tag} dump finds the composer`);
  check(dump.includes('«') && dump.includes('aria-label="Stop"'), `${tag} dump lists button labels`);
  check(!/Claude の返事|ユーザーの発言|Secret session title|lorem/.test(dump), `${tag} dump holds no message text or titles`);
  check(!/session_01ABC/.test(dump), `${tag} dump redacts session ids`);
  check(dump.includes('more like the above'), `${tag} dump folds repeated siblings`);
  check(dump.includes('app banner meta: removed 2, present now 0'), `${tag} dump reports the removed banner meta`);
  console.log('     ' + dump.split('\n').find((l) => l.startsWith('app banner')));
  console.log(`     dump ${dump.length} chars, ${dump.split('\n').length} lines, ${ms} ms`);
  await page.keyboard.press('Control+BracketLeft');
  check(!(await page.evaluate(() => !!document.querySelector('[data-kbd] textarea'))), `${tag} Ctrl+[ closes the sheet`);

  check(dump.includes('url guard: hash=#no_universal_links'), `${tag} dump reports the url guard`);
  await page.goto(fixture + '?y=1#foo');
  await page.waitForTimeout(400);
  check(await page.evaluate(() => location.hash) === '#foo', `${tag} the page's own fragment is left alone`);
  check(errors.length === 0, `${tag} no console errors ${errors.join(' | ')}`);
  await page.close();
}
// Late injection (the script runs after the parser has put the meta in the DOM): reload once, never twice within 2 minutes.
{
  const ctx = await browser.newContext({ viewport: { width: 350, height: 700 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="apple-itunes-app" content="app-id=1"><title>t</title></head><body><p>x</p></body></html>';
  await page.route('https://claude.ai/**', (r) => (r.request().resourceType() === 'document' ? r.fulfill({ contentType: 'text/html', body: html }) : r.fulfill({ status: 204, body: '' })));
  let loads = 0;
  page.on('load', () => { loads++; });
  const waitLoads = async (n) => { for (let i = 0; i < 40 && loads < n; i++) await page.waitForTimeout(50); await page.waitForTimeout(150); };
  const dumpLine = async () => { await page.keyboard.press('D'); await page.waitForTimeout(200); return page.evaluate(() => (document.querySelector('[data-kbd] textarea')?.value || '').split('\n').find((l) => l.startsWith('app banner')) || ''); };

  // (a) normal injection at document-start: no reload
  const c2 = await browser.newContext({ viewport: { width: 350, height: 700 } });
  const p2 = await c2.newPage();
  await p2.route('https://claude.ai/**', (r) => (r.request().resourceType() === 'document' ? r.fulfill({ contentType: 'text/html', body: html }) : r.fulfill({ status: 204, body: '' })));
  let loads2 = 0;
  p2.on('load', () => { loads2++; });
  await p2.addInitScript({ content: script });
  await p2.goto('https://claude.ai/x');
  await p2.waitForTimeout(600);
  check(loads2 === 1, `normal injection: no reload (${loads2} loads)`);
  await p2.keyboard.press('D'); await p2.waitForTimeout(200);
  const ln = await p2.evaluate(() => (document.querySelector('[data-kbd] textarea')?.value || '').split('\n').find((l) => l.startsWith('app banner')) || '');
  check(/removed 1, present now 0; start: readyState=loading .*removed at start 0 \/ while parsing 1; auto reload: no/.test(ln), `normal injection: dump line ${ln}`);
  await c2.close();

  // (b) late injection: meta already there -> exactly one reload
  await page.goto('https://claude.ai/x');
  await waitLoads(1);
  await page.evaluate(script);
  await waitLoads(2);
  check(loads === 2, `late injection: one reload (${loads} loads)`);
  check(await page.evaluate(() => !!sessionStorage.getItem('kbd-claude.bannerReload')), 'late injection: reload time recorded in sessionStorage');
  // (c) late again within 2 minutes: no second reload; the dump says so
  await page.evaluate(script);
  await page.waitForTimeout(600);
  check(loads === 2, `second late injection within 2 min: no reload (${loads} loads)`);
  const l2 = await dumpLine();
  check(/removed at start 1 .*auto reload: skipped \(<2 min\)/.test(l2) && /readyState=complete/.test(l2), `dump line after a skipped reload: ${l2}`);
  // (d) later than 2 minutes: allowed again
  await page.goto('https://claude.ai/x');
  await waitLoads(3);
  await page.evaluate(() => sessionStorage.setItem('kbd-claude.bannerReload', String(Date.now() - 3 * 60 * 1000)));
  await page.evaluate(script);
  await waitLoads(4);
  check(loads === 4, `late injection 3 min after the last reload: reloads again (${loads} loads)`);
  await ctx.close();
}

await browser.close();
console.log(`\n${ok}/${ok + ng} passed (${((ok / (ok + ng)) * 100).toFixed(1)}%)`);
process.exit(ng ? 1 : 0);
