// Always-visible remaining usage (docs/USERSCRIPT.md "Usage") against fixture-code.html. No real claude.ai: every
// request is answered by this file. Run: npm run build:userscript && node userscript/test/usage.mjs
import { loadPlaywright } from './lib.mjs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const script = readFileSync(join(here, '..', 'dist', 'kbd-claude.user.js'), 'utf8');
const html = readFileSync(join(here, 'fixture-code.html'), 'utf8');

let ok = 0, ng = 0;
const check = (cond, name, extra = '') => { if (cond) { ok++; console.log('ok  ', name); } else { ng++; console.log('FAIL', name, extra === '' ? '' : '=> ' + JSON.stringify(extra)); } };

const { chromium } = loadPlaywright();
const browser = await chromium.launch();
const GAUGE = 'Usage: Current session: 12%, Weekly · all models: 34%';
const body = (a, b) => ({ five_hour: { utilization: a, resets_at: '2026-12-20T15:00:00+00:00' }, seven_day: { utilization: b, resets_at: '2026-12-25T09:00:00+00:00' }, seven_day_opus: null, seven_day_sonnet: { utilization: 3, resets_at: null } });

/** One browser context with a controllable API. `api.usage` / `api.orgs`: {status, json|text}. */
async function env(viewport = { width: 430, height: 932 }) {
  const api = { usage: { status: 200, json: body(19, 31) }, orgs: { status: 200, json: [{ uuid: 'ORG-FROM-LIST' }] }, hits: [] };
  const context = await browser.newContext({ viewport });
  await context.addCookies([{ name: 'lastActiveOrg', value: 'ORG1', url: 'https://claude.ai' }]);
  await context.route('https://claude.ai/**', (r) => {
    const u = new URL(r.request().url());
    if (r.request().resourceType() === 'document') return r.fulfill({ contentType: 'text/html', body: html });
    if (u.pathname.startsWith('/api/organizations')) {
      api.hits.push(u.pathname);
      const x = u.pathname.endsWith('/usage') ? api.usage : api.orgs;
      return r.fulfill({ status: x.status, contentType: 'application/json', body: x.text ?? JSON.stringify(x.json ?? {}) });
    }
    return r.fulfill({ status: 204, body: '' });
  });
  await context.addInitScript({ content: script });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const usageHits = () => api.hits.filter((h) => h.endsWith('/usage')).length;
  /** Open a path with a clean localStorage, the sidebar gauge (or none) and an optional seeded cache. */
  async function open(path, { gauge = '', cache = null } = {}) {
    await page.goto('https://claude.ai/code/session_S01');
    await page.waitForTimeout(500); // let this first page's own usage request finish before the storage is reset
    await page.evaluate(([g, c]) => { localStorage.clear(); if (g) localStorage.setItem('fx-gauge', g); if (c) localStorage.setItem('kbd-claude.usage', c); }, [gauge, cache && JSON.stringify(cache)]);
    api.hits.length = 0;
    await page.goto('https://claude.ai' + path);
    await page.waitForFunction(() => window.__fx && document.querySelector('[data-kbd][data-mode]'));
  }
  return { context, page, api, errors, open, usageHits };
}
const chip = (f) => f.evaluate(() => { const c = document.querySelector('[data-kbd][data-mode]'); const s = c?.querySelector('[data-kbd-usage]'); return { text: c?.textContent, mode: c?.dataset.mode, seg: s ? s.textContent : null, color: s ? s.style.color : null, ptr: c ? getComputedStyle(c).pointerEvents : null }; });
const waitSeg = async (f, ms = 4000) => { try { await f.waitForFunction(() => !!document.querySelector('[data-kbd][data-mode] [data-kbd-usage]'), null, { timeout: ms }); return true; } catch { return false; } };
const waitText = async (f, re, ms = 4000) => { try { await f.waitForFunction((s) => new RegExp(s).test(document.querySelector('[data-kbd][data-mode]')?.textContent || ''), re, { timeout: ms }); return true; } catch { return false; } };
const dumpLine = async (page) => { await page.keyboard.press('Escape'); await page.waitForTimeout(100); await page.keyboard.press('D'); await page.waitForTimeout(300); const t = await page.evaluate(() => document.querySelector('[data-kbd] textarea')?.value || ''); await page.keyboard.press('Escape'); await page.waitForTimeout(100); return t.split('\n').find((l) => l.startsWith('usage:')) || ''; };
const ring = (f) => f.evaluate(() => { const r = document.querySelector('[data-kbd-ring]'); return r && getComputedStyle(r).display !== 'none' ? r.textContent.trim() : null; });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* 1. API ok */
{
  const e = await env();
  await e.open('/code/session_S01');
  check(await waitText(e.page, '19%'), '1 API ok: the chip shows 19%');
  const c = await chip(e.page);
  check(c.seg === ' · 19%' && c.color === '' && c.mode === 'INS' && c.ptr === 'none', '1 segment text, default colour, plain data-mode, pointer-events none', c);
  await e.page.waitForFunction(() => document.querySelector('[data-kbd-ring]') && getComputedStyle(document.querySelector('[data-kbd-ring]')).display !== 'none', null, { timeout: 3000 }).catch(() => {});
  check(await ring(e.page) === '19', '1 the ring shows 19', await ring(e.page));
  await e.page.keyboard.press('Escape'); await e.page.waitForTimeout(100);
  await e.page.keyboard.press('m'); await e.page.waitForTimeout(200);
  const sheet = await e.page.evaluate(() => document.querySelector('[data-kbd-ringsheet]')?.textContent || '');
  check(/5h: 19%/.test(sheet) && /週: 31%/.test(sheet) && /週Sonnet: 3%/.test(sheet) && !/Opus/.test(sheet) && sheet.includes('公式の表示') && /リセット/.test(sheet), '1 m opens a sheet listing 5h 19 and 週 31 with reset times', sheet);
  const line = await dumpLine(e.page);
  check(/source=api/.test(line) && /5h 19% \(resets 2026-12-20/.test(line) && /週 31%/.test(line) && /api: ok/.test(line) && /cache age=\d+s/.test(line), '1 dump usage: line', line);
  check(e.usageHits() === 1 && !e.api.hits.some((h) => h === '/api/organizations'), '1 one usage request, org id from the cookie (no org list)', e.api.hits);
  check(e.errors.length === 0, '1 no page errors', e.errors);
  await e.context.close();
}

/* 2. thresholds */
for (const [v, want, label] of [[85, 'rgb(245, 165, 36)', 'amber'], [96, 'rgb(239, 68, 68)', 'red']]) {
  const e = await env();
  e.api.usage.json = body(v, 10);
  await e.open('/code/session_S01');
  await waitSeg(e.page);
  await waitText(e.page, `${v}%`);
  const c = await chip(e.page);
  check(c.seg === ` · ${v}%` && c.color === want, `2 ${v}% -> ${label} segment`, c);
  await e.context.close();
}

/* 3. API 404 -> DOM fallback */
{
  const e = await env();
  e.api.usage = { status: 404, text: 'nope' };
  await e.open('/code/session_S01', { gauge: GAUGE });
  check(await waitText(e.page, '12%'), '3 API 404: the chip falls back to the gauge (12%)', await chip(e.page));
  const line = await dumpLine(e.page);
  check(/source=dom/.test(line) && /api: 404/.test(line) && line.includes(JSON.stringify(GAUGE)), '3 dump: source=dom, api: 404, full label', line);
  await e.page.keyboard.press('Escape'); await e.page.waitForTimeout(100);
  await e.page.keyboard.press('m'); await e.page.waitForTimeout(200);
  const sheet = await e.page.evaluate(() => document.querySelector('[data-kbd-ringsheet]')?.textContent || '');
  check(sheet.includes('Current session: 12%') && sheet.includes('Weekly · all models: 34%'), '3 sheet lists the gauge items', sheet);
  await e.page.evaluate(() => { dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); });
  await e.page.waitForTimeout(500);
  check(e.usageHits() === 1, '3 failure backs off (5 min): focus / visibilitychange do not retry', e.usageHits());
  await e.context.close();
}

/* 4. nothing at all */
{
  const e = await env();
  e.api.usage = { status: 404, text: '' };
  await e.open('/code/session_S01');
  await e.page.waitForTimeout(800);
  const c = await chip(e.page);
  check(c.seg === null && c.text === 'INS' && c.mode === 'INS', '4 no API, no gauge: no segment, the mode stays', c);
  check(await ring(e.page) === null, '4 no ring');
  const line = await dumpLine(e.page);
  check(/source=none/.test(line) && /api: 404/.test(line), '4 dump says none', line);
  await e.context.close();
}

/* 4b. odd shapes */
{
  const e = await env();
  e.api.usage = { status: 200, text: 'not json' };
  await e.open('/code/session_S01');
  await e.page.waitForTimeout(600);
  check(/api: not json/.test(await dumpLine(e.page)), '4b non-JSON answer is recorded');
  e.api.usage = { status: 200, json: { hello: 1 } };
  await e.context.close();
  const f = await env();
  f.api.usage = { status: 200, json: { hello: 1 } };
  await f.open('/code/session_S01');
  await f.page.waitForTimeout(600);
  check(/api: no utilization/.test(await dumpLine(f.page)) && (await chip(f.page)).seg === null, '4b no utilization found is recorded');
  await f.context.close();
  const g = await env();
  await g.context.clearCookies();
  await g.open('/code/session_S01');
  await waitText(g.page, '19%');
  check(g.api.hits[0] === '/api/organizations' && g.api.hits[1] === '/api/organizations/ORG-FROM-LIST/usage', '4b without the cookie: org list, first uuid', g.api.hits);
  await g.context.close();
}

/* 5. fresh cache -> no request */
{
  const e = await env();
  await e.open('/code/session_S01', { cache: { at: Date.now() - 5000, items: [{ key: 'five_hour', name: '5h', pct: 42, resets: '2026-12-20T15:00:00+00:00' }] } });
  check(await waitText(e.page, '42%'), '5 a fresh cache is shown (42%)');
  await e.page.waitForTimeout(1500);
  check(e.usageHits() === 0, '5 no request while the cache is younger than 60 s', e.api.hits);
  await e.context.close();
  const f = await env();
  await f.open('/code/session_S01', { cache: { at: Date.now() - 120000, items: [{ key: 'five_hour', name: '5h', pct: 42 }] } });
  check(await waitText(f.page, '19%'), '5 an old cache is refreshed from the API (19%)');
  check(f.usageHits() === 1, '5 exactly one request', f.api.hits);
  await f.context.close();
}

/* 6. chat page */
{
  const e = await env();
  await e.open('/new');
  check(await waitText(e.page, '19%'), '6 /new: the chip shows the usage', await chip(e.page));
  await e.context.close();
}

/* 7. split view */
{
  const e = await env();
  await e.open('/code/session_S01');
  await waitText(e.page, '19%');
  await e.page.evaluate(() => localStorage.removeItem('kbd-claude.usage'));
  e.api.hits.length = 0;
  await e.page.setViewportSize({ width: 932, height: 430 });
  const pane = (id) => e.page.frame({ name: `kbd-pane-${id}` });
  for (let i = 0; i < 80 && !(pane('a') && pane('b')); i++) await sleep(100);
  check(!!pane('a') && !!pane('b'), '7 the two panes exist');
  const okA = await waitText(pane('a'), '19%', 6000), okB = await waitText(pane('b'), '19%', 6000);
  check(okA && okB, '7 both panes show 19% in their chips', [okA, okB]);
  await e.page.waitForTimeout(800);
  check(e.usageHits() >= 1 && e.usageHits() <= 2, '7 at most 2 API requests across both panes (the cache is shared)', e.usageHits());
  await e.context.close();
}

console.log(`\nusage: ${ok} ok, ${ng} FAIL`);
await browser.close();
process.exit(ng ? 1 : 0);
