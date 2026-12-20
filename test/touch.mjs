// Touch-layer checks (docs/TOUCH.md §6, §7.4) on a phone look-alike page, 390x844 and 430x932, real CDP touches.
// Run: npm run build:userscript && node userscript/test/touch.mjs
import { loadPlaywright } from './lib.mjs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const script = readFileSync(join(here, '..', 'dist', 'kbd-claude.user.js'), 'utf8');
const fixture = readFileSync(join(here, 'fixture-touch.html'), 'utf8');
const URL_ = 'https://claude.ai/code/session_test';

let ok = 0, ng = 0;
const check = (cond, name) => { if (cond) { ok++; console.log('ok  ', name); } else { ng++; console.log('FAIL', name); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { chromium } = loadPlaywright();
const browser = await chromium.launch();

async function open(w, h, { storage = {}, query = '' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route('https://claude.ai/**', (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === '/code/session_test') return route.fulfill({ status: 200, contentType: 'text/html', body: fixture });
    return route.fulfill({ status: 204, body: '' });
  });
  await page.addInitScript((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, storage);
  await page.addInitScript({ content: script });
  await page.goto(URL_ + query);
  await page.waitForTimeout(400);
  const cdp = await ctx.newCDPSession(page);
  /** pts: [x, y, dtMs] steps after the first; the first point is the touchStart. Real time and event time advance together. */
  const swipe = async (x0, y0, steps, { end = true } = {}) => {
    const base = Date.now();
    const ts = (ms) => (base + ms) / 1000;
    let now = 0;
    const send = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 0 }], timestamp: ts(now) });
    await send('touchStart', x0, y0);
    let lx = x0, ly = y0;
    for (const [x, y, dt] of steps) {
      now += dt;
      if (dt > 0) await sleep(dt);
      await send('touchMove', x, y);
      lx = x; ly = y;
    }
    if (end) await send('touchEnd', lx, ly);
  };
  return { ctx, page, cdp, errors, swipe };
}

const sheetInfo = (page) => page.evaluate(() => {
  const s = document.getElementById('frame-peek-popover');
  return { state: s.dataset.sideSheet, left: s.getBoundingClientRect().left, style: s.getAttribute('style'), log: window.__fx.log.slice() };
});
const reset = async (page) => { // fixture back to "shut", log empty
  await page.evaluate(() => { document.getElementById('frame-peek-popover').dataset.sideSheet = 'shut'; window.__fx.log.length = 0; });
  await page.waitForTimeout(350);
};
const leftovers = (page) => page.evaluate(() => ({
  dim: document.querySelectorAll('[data-kbd-dim],[data-kbd-peek]').length,
  sheetStyle: document.getElementById('frame-peek-popover').getAttribute('style'),
  html: document.documentElement.getAttribute('style'), body: document.body.getAttribute('style'),
}));
/** Horizontal drag with n steps of equal length over `ms` total. */
const drag = (x0, y0, dx, ms, n = 6) => Array.from({ length: n }, (_, i) => [x0 + (dx * (i + 1)) / n, y0 + (i % 2), ms / n]);

for (const [w, h] of [[390, 844], [430, 932]]) {
  const tag = `${w}x${h}`;
  const { ctx, page, cdp, swipe, errors } = await open(w, h);
  const Y = 450;
  const s0 = await sheetInfo(page);
  const W = w;
  check(s0.state === 'shut' && Math.abs(s0.left + W) < 2, `${tag} fixture starts shut at L0=-W (${s0.left})`);
  const L0 = s0.left;

  // 1 + 2: swipe right by 60 %, check the sheet follows the finger, then it opens with exactly one click.
  const dx60 = Math.round(w * 0.6);
  await swipe(60, Y, drag(60, Y, 150, 300, 5), { end: false });
  const mid = await sheetInfo(page);
  check(Math.abs(mid.left - (L0 + 150 - 0)) <= 3 + 2, `${tag} 2 mid-drag the sheet follows the finger (left ${mid.left.toFixed(1)}, want ${(L0 + 150 - 2).toFixed(1)}±5)`);
  check(await page.evaluate(() => document.querySelectorAll('[data-kbd-dim]').length) === 1, `${tag} 2 dim layer shown while dragging`);
  check(mid.style && mid.style.includes('translate'), `${tag} 2 we use the CSS translate property`);
  // touchcancel always cancels: back to L0, no click, nothing left over
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await page.waitForTimeout(500);
  let s = await sheetInfo(page);
  const lo = await leftovers(page);
  check(s.state === 'shut' && s.log.length === 0 && Math.abs(s.left - L0) < 2 && lo.dim === 0 && lo.sheetStyle === null, `${tag} 2 touchcancel springs back, no leftovers (dim ${lo.dim}, style ${JSON.stringify(lo.sheetStyle)})`);
  await reset(page);

  // 1: clean 60 % swipe
  await swipe(60, Y, drag(60, Y, dx60, 300));
  await page.waitForTimeout(600);
  s = await sheetInfo(page);
  check(s.state === 'open' && s.log.filter((x) => x === 'trigger').length === 1 && s.log.length === 1, `${tag} 1 swipe right 60 % opens, trigger clicked once (${s.log})`);
  let l = await leftovers(page);
  check(l.dim === 0 && l.sheetStyle === null, `${tag} 1 no leftovers after commit`);

  // 5: swipe left on the open sheet closes it
  await swipe(w - 60, Y, drag(w - 60, Y, -dx60, 300));
  await page.waitForTimeout(600);
  s = await sheetInfo(page);
  l = await leftovers(page);
  check(s.state === 'shut' && s.log.join() === 'trigger,close', `${tag} 5 swipe left closes, close clicked once (${s.log})`);
  check(l.dim === 0 && l.sheetStyle === null && Math.abs(s.left - L0) < 2, `${tag} 5 no leftovers, sheet at L0`);
  await reset(page);

  // 3: short slow swipe cancels, no click, exact style restored
  await swipe(60, Y, drag(60, Y, Math.round(w * 0.08), 400, 6));
  await page.waitForTimeout(500);
  s = await sheetInfo(page);
  l = await leftovers(page);
  check(s.state === 'shut' && s.log.length === 0 && Math.abs(s.left - L0) < 2 && s.style === s0.style && l.dim === 0, `${tag} 3 short slow swipe springs back (log ${s.log.length}, left ${s.left.toFixed(1)}, style ${JSON.stringify(s.style)})`);

  // 4: fast flick (60 px in 60 ms) opens
  await swipe(60, Y, [[80, Y, 20], [100, Y, 20], [120, Y, 20]]);
  await page.waitForTimeout(600);
  s = await sheetInfo(page);
  check(s.state === 'open' && s.log.join() === 'trigger', `${tag} 4 fast flick opens (${s.log})`);
  await reset(page);

  // 6: vertical swipe on the transcript scrolls it and does nothing else
  const trTop0 = await page.evaluate(() => document.getElementById('tr').scrollTop);
  await swipe(200, 650, [[200, 600, 16], [200, 520, 16], [200, 440, 16], [200, 360, 16], [200, 300, 16]]);
  await page.waitForTimeout(300);
  s = await sheetInfo(page);
  check(s.state === 'shut' && s.log.length === 0 && await page.evaluate(() => document.getElementById('tr').scrollTop) > trTop0, `${tag} 6 vertical swipe scrolls the transcript, sidebar untouched`);

  // 7: swipe starting inside the horizontally scrollable code block
  await page.waitForTimeout(900); // let the fling of the previous scroll finish
  await page.evaluate(() => { document.getElementById('tr').scrollTop = 0; });
  await page.waitForTimeout(300);
  const cb = await page.evaluate(() => { const r = document.getElementById('code').getBoundingClientRect(); return { x: r.left + 40, y: r.top + r.height / 2 }; });
  await swipe(cb.x, cb.y, drag(cb.x, cb.y, 200, 250));
  await page.waitForTimeout(400);
  s = await sheetInfo(page);
  check(s.state === 'shut' && s.log.length === 0, `${tag} 7 swipe in a horizontally scrollable code block is left alone`);

  // 8: edge start ignored
  await swipe(10, Y, drag(10, Y, 250, 250));
  await page.waitForTimeout(400);
  s = await sheetInfo(page);
  check(s.state === 'shut' && s.log.length === 0, `${tag} 8 swipe from x=10 is ignored`);

  // 9: long press, then move
  await swipe(60, Y, [[60, Y, 400], [120, Y, 20], [200, Y, 20], [300, Y, 20]]);
  await page.waitForTimeout(400);
  s = await sheetInfo(page);
  check(s.state === 'shut' && s.log.length === 0, `${tag} 9 long press then move is ignored`);

  // 10: wrong direction does nothing
  await swipe(w - 60, Y, drag(w - 60, Y, -220, 250));
  await page.waitForTimeout(400);
  s = await sheetInfo(page);
  check(s.state === 'shut' && s.log.length === 0, `${tag} 10a swipe left while shut: nothing`);
  await page.evaluate(() => document.getElementById('frame-peek-popover').dataset.sideSheet = 'open');
  await page.waitForTimeout(350);
  await swipe(60, Y, drag(60, Y, 250, 250));
  await page.waitForTimeout(400);
  s = await sheetInfo(page);
  l = await leftovers(page);
  check(s.state === 'open' && s.log.length === 0 && l.sheetStyle === null && l.dim === 0, `${tag} 10b swipe right while open: nothing`);
  await reset(page);

  // 11: tap targets
  const tr = await page.evaluate(() => {
    const b = document.querySelector('button[data-testid="sidebar-compact-trigger"]');
    const r = b.getBoundingClientRect();
    const hit = (x, y) => document.elementFromPoint(x, y) === b;
    const style = [...document.querySelectorAll('style[data-kbd]')].find((e) => e.textContent.includes('inset:-8px'));
    const before = JSON.stringify(r);
    style.disabled = true;
    const after = JSON.stringify(b.getBoundingClientRect());
    style.disabled = false;
    const hdrBtn = document.querySelector('[data-perf-region="header"] [role="toolbar"] button[data-cds-icon-only]');
    const hr = hdrBtn.getBoundingClientRect();
    return { left: hit(r.left - 6, r.top + r.height / 2), below: hit(r.left + r.width / 2, r.bottom + 6), far: hit(r.left + r.width / 2, r.bottom + 14), same: before === after,
      hdr: document.elementFromPoint(hr.left + hr.width / 2, hr.bottom + 6) === hdrBtn };
  });
  check(tr.left && tr.below && !tr.far, `${tag} 11 hit area reaches 6 px outside the trigger, not 14 px (left ${tr.left}, below ${tr.below}, far ${tr.far})`);
  check(tr.same && tr.hdr, `${tag} 11 trigger box unchanged by our CSS; header icon buttons get the area too`);

  // 12: jiggle guard
  await page.evaluate(() => { document.scrollingElement.scrollTop = 40; });
  await page.waitForTimeout(300);
  check(await page.evaluate(() => document.scrollingElement.scrollTop) === 0, `${tag} 12 document scroll is reset to 0`, { active: await page.evaluate(() => document.activeElement && document.activeElement.tagName) });
  // composer focused with a hardware keyboard (visual viewport full height): still reset
  await page.evaluate(() => { document.querySelector('[data-testid="code-prompt-input"]').focus(); document.scrollingElement.scrollTop = 40; });
  await page.waitForTimeout(300);
  check(await page.evaluate(() => document.scrollingElement.scrollTop) === 0, `${tag} 12 reset while the composer is focused with a hardware keyboard`);
  // composer focused with an on-screen keyboard (visual viewport 300 px shorter): left alone
  const fakeVV = await page.evaluate(() => {
    const real = window.visualViewport;
    try { Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => ({ width: innerWidth, height: innerHeight - 300, scale: 1, addEventListener() {}, removeEventListener() {} }) }); } catch { return false; }
    window.__realVV = real; return window.visualViewport.height === innerHeight - 300;
  });
  check(fakeVV, `${tag} 12 (test setup) visualViewport can be faked`);
  await page.evaluate(() => { document.scrollingElement.scrollTop = 40; });
  await page.waitForTimeout(300);
  check(await page.evaluate(() => document.scrollingElement.scrollTop) === 40, `${tag} 12 not reset while an on-screen keyboard is up`);
  await page.evaluate(() => { Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => window.__realVV }); document.scrollingElement.scrollTop = 0; });
  await page.evaluate(() => { document.activeElement.blur(); });
  await page.waitForTimeout(300);

  // 14: ring
  const ringInfo = () => page.evaluate(() => {
    const r = document.querySelector('[data-kbd-ring]');
    if (!r) return null;
    const b = r.getBoundingClientRect();
    const overlaps = [...document.querySelectorAll('[data-perf-region="header"] button, [data-testid="sidebar-compact-trigger"]')].some((x) => {
      const q = x.getBoundingClientRect();
      return q.left < b.right && q.right > b.left && q.top < b.bottom && q.bottom > b.top;
    });
    return { text: r.textContent, level: r.dataset.level, top: b.top, bottom: b.bottom, left: b.left, right: b.right, overlaps, shown: getComputedStyle(r).display !== 'none' };
  });
  let ri = await ringInfo();
  check(ri && ri.shown && ri.text.trim() === '8' && ri.level === 'ok', `${tag} 14 ring shows 8 (${JSON.stringify(ri && ri.text)})`);
  check(ri && ri.bottom <= 60 && ri.left >= w - 50 && ri.right <= w && !ri.overlaps, `${tag} 14 ring in the top 60 / right 50 px, no header button under it (${ri && [ri.top, ri.bottom, ri.left, ri.right].join(',')})`);
  await page.evaluate(() => document.getElementById('usage').setAttribute('aria-label', 'Usage: Weekly · all models: 85%, Session: 30%'));
  await page.waitForTimeout(400);
  ri = await ringInfo();
  check(ri.level === 'amber' && ri.text.trim() === '85', `${tag} 14 85 % -> amber`);
  await page.evaluate(() => document.getElementById('usage').setAttribute('aria-label', 'Usage: Weekly · all models: 96%, Session: 30%'));
  await page.waitForTimeout(400);
  check((await ringInfo()).level === 'red', `${tag} 14 96 % -> red`);
  await page.evaluate(() => document.getElementById('usage').setAttribute('aria-label', 'Usage: Weekly · all models: 8%, Session: 30%'));
  await page.waitForTimeout(400);
  await page.touchscreen.tap((ri.left + ri.right) / 2, (ri.top + ri.bottom) / 2);
  await page.waitForTimeout(200);
  const sh = await page.evaluate(() => document.querySelector('[data-kbd-ringsheet]')?.textContent || '');
  check(sh.includes('all models: 8%') && sh.includes('Session: 30%') && sh.includes('公式の表示'), `${tag} 14 tapping the ring lists both parts`);
  await page.locator('[data-kbd-ringsheet] button', { hasText: '公式の表示' }).tap();
  await page.waitForTimeout(500);
  s = await sheetInfo(page);
  check(s.state === 'open' && s.log.join() === 'trigger,usage' && !(await page.evaluate(() => !!document.querySelector('[data-kbd-ringsheet]'))), `${tag} 14 "公式の表示" opens the sidebar and clicks the usage button (${s.log})`);
  check(!(await ringInfo()).shown, `${tag} 14 ring hidden while the sidebar is open`);
  await reset(page);

  // 16 + 13: dump
  await page.keyboard.press('D');
  const dump = await page.evaluate(() => document.querySelector('[data-kbd] textarea')?.value || '');
  const tl = dump.split('\n').find((x) => x.startsWith('touch:')) || '';
  check(/^touch: doc scroll resets \d+, swipes opened \d+\/closed \d+\/cancelled \d+, tap targets \d+ selectors \(skipped: .*\), .*viewport inner \d+x\d+ vv \d+x\d+ scale [\d.]+ scrollHeight \d+, focus zoom guard: .*maximum-scale=1/.test(tl), `${tag} 13 dump has the touch line`);
  console.log('     ' + tl);
  const sp = dump.split('## style probe')[1]?.split('\n## ')[0] || '';
  check(/- html html -> /.test(sp) && /- body body -> /.test(sp) && /vars on html:/.test(sp) && /visualViewport/.test(sp), `${tag} 16 style probe has html/body, vars and viewport lines`);
  check(/- prose \[data-cds="Prose"\] -> [\d.]+px \/ [\d.]+px \/ system-ui \/ h [\d.]+px/.test(sp) && /- sidebar row #frame-peek-popover li\[data-row\] -> /.test(sp), `${tag} 16 style probe reports prose and sidebar row`);
  check(!/Sample (request|reply|session)/.test(dump.split('## tree')[0]), `${tag} 16 probe leaks no message text`);
  // 17: focus zoom guard: maximum-scale=1 is in the viewport meta, and comes back when the page rewrites the meta
  const vp = () => page.evaluate(() => document.querySelector('meta[name="viewport"]')?.getAttribute('content') || '');
  const v1 = await vp();
  check(/maximum-scale=1$/.test(v1) && /width=device-width/.test(v1) && /initial-scale=1/.test(v1), `${tag} 17 viewport meta gets maximum-scale=1, keeps the rest (${v1})`);
  await page.evaluate(() => { document.querySelector('meta[name="viewport"]').setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=5'); });
  await page.waitForTimeout(50);
  const v2 = await vp();
  check(/maximum-scale=1$/.test(v2) && !/maximum-scale=5/.test(v2), `${tag} 17 a rewritten viewport meta is fixed again (${v2})`);
  await page.evaluate(() => { const m = document.querySelector('meta[name="viewport"]'); m.remove(); const n = document.createElement('meta'); n.name = 'viewport'; n.content = 'width=device-width'; document.head.appendChild(n); });
  await page.waitForTimeout(50);
  check(/^width=device-width, maximum-scale=1$/.test(await vp()), `${tag} 17 a replaced viewport meta is fixed again`);
  check(/swipes opened [1-9]/.test(tl) && /closed [1-9]/.test(tl), `${tag} 13 touch line counts the swipes that happened (${/swipes[^,]*/.exec(tl)})`);
  await page.keyboard.press('Escape');

  // 7.2 CSS: text size rule + row styling
  const css = await page.evaluate(() => [...document.querySelectorAll('style[data-kbd]')].map((e) => e.textContent).join('\n'));
  check(css.includes('text-size-adjust:112%') && css.includes('--df-row-font:calc(14px * 1.12)') && css.includes('min-height:48px'), `${tag} 7.2 text-size-adjust 112 %, row font x1.12, rows 48 px`);
  check(await page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorY) === 'none', `${tag} 5 overscroll-behavior none`);
  check(await page.evaluate(() => getComputedStyle(document.querySelector('#frame-peek-popover')).getPropertyValue('--df-row-font').trim()) === 'calc(14px * 1.12)', `${tag} 7.2 --df-row-font follows the skin`);

  check(errors.length === 0, `${tag} 0 console / page errors ${errors.join(' | ')}`);
  await ctx.close();

  // 15: skin off
  const off = await open(w, h, { storage: { 'kbd-claude.skin': 'off' } });
  const oi = await off.page.evaluate(() => ({
    ring: !!document.querySelector('[data-kbd-ring]'),
    css: [...document.querySelectorAll('style[data-kbd]')].map((e) => e.textContent).join('\n'),
  }));
  check(!oi.ring && !oi.css.includes('text-size-adjust') && !oi.css.includes('inset:-8px') && !oi.css.includes('--df-row-font'), `${tag} 15 skin off: no ring, no tap-target or text-size CSS`);
  await off.swipe(60, Y, drag(60, Y, dx60, 300));
  await off.page.waitForTimeout(600);
  s = await sheetInfo(off.page);
  check(s.state === 'open' && s.log.join() === 'trigger', `${tag} 15 skin off: swipes still work`);
  check(off.errors.length === 0, `${tag} 15 no errors with the skin off`);
  await off.ctx.close();

  // text scale setting
  const sc = await open(w, h, { storage: { 'kbd-claude.textScale': '125' } });
  check((await sc.page.evaluate(() => [...document.querySelectorAll('style[data-kbd]')].map((e) => e.textContent).join('\n'))).includes('text-size-adjust:125%'), `${tag} 7.2 textScale setting 125 is used`);
  await sc.ctx.close();
}

// Fallback: a shut sheet that is not painted (visibility: hidden) -> edge peek, then a normal open.
{
  const { ctx, page, swipe, errors } = await open(390, 844, { query: '?peek' });
  await swipe(60, 450, drag(60, 450, 120, 200, 4), { end: false });
  const mid = await page.evaluate(() => { const p = document.querySelector('[data-kbd-peek]'); return p ? { w: p.getBoundingClientRect().width, text: p.textContent } : null; });
  check(mid && Math.abs(mid.w - 120) <= 3 && mid.text.includes('一覧'), `peek: edge panel follows the finger (${mid && mid.w})`);
  await swipe(60 + 120, 450, [], { end: true }).catch(() => {});
  await page.waitForTimeout(700);
  const s = await sheetInfo(page);
  check(s.log.length <= 1, 'peek: no stray clicks');
  await page.evaluate(() => { document.getElementById('frame-peek-popover').dataset.sideSheet = 'shut'; window.__fx.log.length = 0; });
  await page.waitForTimeout(400);
  await swipe(60, 450, drag(60, 450, 260, 250));
  await page.waitForTimeout(700);
  const s2 = await sheetInfo(page);
  const lo = await page.evaluate(() => ({ n: document.querySelectorAll('[data-kbd-peek],[data-kbd-dim]').length, st: document.getElementById('frame-peek-popover').getAttribute('style') }));
  check(s2.state === 'open' && s2.log.join() === 'trigger' && lo.n === 0 && lo.st === null, `peek: commit opens the real sheet, nothing left (${s2.log}, ${JSON.stringify(lo)})`);
  check(errors.length === 0, `peek: no errors ${errors.join('|')}`);
  await ctx.close();
}

// The K help sheet scrolls under a finger, even when the page's own touchmove listener calls preventDefault (350 px wide).
{
  const { ctx, page, swipe, errors } = await open(350, 700);
  await page.evaluate(() => {
    window.__tm = 0;
    window.addEventListener('touchmove', (e) => { window.__tm++; e.preventDefault(); }, { capture: true, passive: false });
  });
  await page.evaluate(() => document.activeElement?.blur?.());
  await page.keyboard.press('K');
  await page.waitForTimeout(150);
  const info = () => page.evaluate(() => { const e = document.querySelector('[data-kbd] [data-kbd-scroll]'); return e && { t: e.scrollTop, h: e.clientHeight, sh: e.scrollHeight, w: e.clientWidth, sw: e.scrollWidth }; });
  const i0 = await info();
  check(i0 && i0.sw <= i0.w && i0.sh > i0.h, `350px: help is tall and has no horizontal overflow (${JSON.stringify(i0)})`);
  check(await page.evaluate(() => document.querySelector('[data-kbd][data-mode]')?.dataset.mode) === 'TXT', '350px: chip says TXT');
  await swipe(175, 500, [[175, 440, 40], [175, 380, 40], [175, 320, 40], [175, 260, 40]]);
  await page.waitForTimeout(400);
  const i1 = await info();
  check(i1 && i1.t > 50, `finger swipe scrolls the help (scrollTop ${i1 && i1.t})`);
  check(await page.evaluate(() => window.__tm) === 0, 'the page-level touchmove listener (preventDefault) never saw a touch on our sheet');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  await swipe(175, 500, [[175, 460, 40], [175, 420, 40]]);
  check(await page.evaluate(() => window.__tm) > 0, 'control: the same listener does see touches on the page itself');
  check(errors.length === 0, `350px help: no errors ${errors.join('|')}`);
  await ctx.close();
}

await browser.close();
console.log(`\n${ok}/${ok + ng} passed (${((ok / (ok + ng)) * 100).toFixed(1)}%)`);
process.exit(ng ? 1 : 0);
