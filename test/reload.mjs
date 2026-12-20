// "A reload runs on its own and sends me to a different session": hidden-time orientation changes are ignored, the same pair is
// restored after a portrait round trip, the split log (hashed paths) is in the dump, and a shell / pane reload is noted in the split log (reload-noticed).
// Run: npm run build && node test/reload.mjs     BUILD=<file> runs it against another build (negative proof against main).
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
const withPi = script;

let context, page;
async function newPage(src) {
  if (context) await context.close();
  context = await browser.newContext({ viewport: PORTRAIT });
  page = await context.newPage();
  await context.route('https://claude.ai/**', (r) => (r.request().resourceType() === 'document'
    ? r.fulfill({ contentType: 'text/html', body: html }) : r.fulfill({ status: 204, body: '' })));
  await context.addInitScript({ content: src });
}
/** Headless Chromium delivers no resize / media-query events to the shell (a document that called window.stop()) and updates innerWidth about 2.5 s late.
 * So: set the viewport, wait until innerWidth shows it, then dispatch the `resize` the browser would have sent. */
const rotate = async (size) => {
  await page.setViewportSize(size);
  try { await page.waitForFunction((w) => (document.documentElement.getBoundingClientRect(), innerWidth === w), size.width, { timeout: 8000, polling: 100 }); } catch { /* the page may be navigating */ }
  await page.evaluate(() => window.dispatchEvent(new Event('resize'))).catch(() => {});
};
const sleep = (ms) => page.waitForTimeout(ms);
const press = async (k, ms = 60) => { await page.keyboard.press(k); await sleep(ms); };
const pane = (id) => page.frame({ name: `kbd-pane-${id}` });
const qs = (n) => page.evaluate((k) => new URLSearchParams(location.search).get(k), n);
const isShell = () => page.evaluate(() => location.search.includes('kbd-split='));
const waitUrl = async (pred, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { if (pred(new URL(page.url()))) return true; await sleep(100); } return false; };
const waitMode = async (f, m) => { try { await f.waitForFunction((x) => document.querySelector('[data-kbd][data-mode]')?.dataset.mode === x, m, { timeout: 4000 }); return true; } catch { return false; } };
const bothBooted = async () => { for (let i = 0; i < 120; i++) { let r = true; for (const id of ['a', 'b']) { const f = pane(id); try { r = r && !!f && await f.evaluate(() => !!window.__fx && !!document.querySelector('[data-kbd][data-mode]')); } catch { r = false; } } if (r) return true; await sleep(100); } return false; };
/** document.visibilityState override + the event, in the top frame (what the shell / normal page listens to). */
const setVis = (v) => page.evaluate((x) => { Object.defineProperty(document, 'visibilityState', { get: () => x, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, v);
const dumpText = async () => { await press('D', 250); const t = await page.evaluate(() => document.querySelector('[data-kbd] textarea')?.value || ''); await press('Escape'); return t; };

async function startSingle(prev, cur, pins = []) {
  await rotate(PORTRAIT);
  await page.goto('https://claude.ai' + S(prev));
  await page.evaluate((p) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem('fx-pins', JSON.stringify(p)); }, pins.map((n) => `session_S0${n}`));
  await page.goto('https://claude.ai' + S(prev));
  await page.waitForFunction(() => window.__fx && document.querySelector('[data-kbd][data-mode]'));
  await sleep(300);
  await page.goto('https://claude.ai' + S(cur));
  await page.waitForFunction(() => window.__fx && document.querySelector('[data-kbd][data-mode]'));
  await waitMode(page.mainFrame(), 'INS');
}

await newPage(withPi);

/* ===== 1. shell, right pane active; portrait resize while hidden ===== */
await startSingle(2, 1, [5, 3]);
await rotate(LAND);
check(await waitUrl((u) => u.search.includes('kbd-split=')), 'landscape -> shell');
check(await bothBooted(), 'both panes booted');
await press('Control+w'); await press('l', 300);
eq(await qs('f'), 'b', 'C-w l: f=b');
const pair = await qs('kbd-split');
eq(pair, `${S(1)},${S(2)}`, 'pair A=S1 B=S2');
const urlBefore = page.url();
await page.evaluate(() => { window.__marker = 'same-document'; });
await setVis('hidden');
await rotate(PORTRAIT); // the lock screen is portrait-only
await sleep(1200);
check(await isShell(), 'hidden + portrait resize: the shell does not leave');
eq(await page.evaluate(() => window.__marker), 'same-document', 'hidden + portrait: no reload (same document)');
await rotate(LAND);
await setVis('visible');
await sleep(2400);
check(await isShell(), 'back visible in landscape: still the shell');
eq(page.url(), urlBefore, 'URL (pair and f=b) unchanged');
eq(await page.evaluate(() => window.__marker), 'same-document', 'still the same document');

/* portrait resize right after coming back visible (iOS settles late): inside the grace period nothing is decided */
await setVis('hidden');
await sleep(100);
await setVis('visible');
await rotate(PORTRAIT);
await sleep(700); // > 400 ms stable time, < 1.5 s grace
await rotate(LAND);
await sleep(1900);
check(await isShell(), 'portrait blip inside the grace period after visible: no leave');

/* ===== 2. a real, visible rotation to portrait still leaves; coming back restores the same pair ===== */
await rotate(PORTRAIT);
check(await waitUrl((u) => !u.search.includes('kbd-split=')), 'visible rotation to portrait leaves the split');
eq(new URL(page.url()).pathname, S(2), 'it opens the active pane (b = S2)');
await page.waitForFunction(() => window.__fx && document.querySelector('[data-kbd][data-mode]'));
await rotate(LAND);
check(await waitUrl((u) => u.search.includes('kbd-split=')), 'rotating back: split again');
eq(await qs('kbd-split'), pair, 'the SAME pair (A=S1, B=S2) restored');
eq(await qs('f'), 'b', 'the same f=b (active pane b) restored');
check(await bothBooted(), 'panes booted again');

/* ===== 3. split log in the dump; paths hashed ===== */
await rotate(PORTRAIT);
check(await waitUrl((u) => !u.search.includes('kbd-split=')), 'portrait again');
await page.waitForFunction(() => window.__fx && document.querySelector('[data-kbd][data-mode]'));
await waitMode(page.mainFrame(), 'INS'); await press('Escape'); await waitMode(page.mainFrame(), 'NOR');
const d = await dumpText();
const dl = d.split('\n');
const logPart = [];
for (let i = dl.indexOf('split log:') + 1; i < dl.length && dl[i] !== ''; i++) logPart.push(dl[i]);
check(d.includes('\nsplit log:\n'), 'dump has a "split log:" section');
const L = logPart.join('\n');
check(/ normal start nav=navigate path=\/code\/session_[0-9a-z]{6}\b/.test(L), 'log: page start with nav type and hashed path', logPart.slice(0, 3));
check(/ shell start nav=\w+ path=\/code shell a=\/code\/session_[0-9a-z]{6} b=\/code\/session_[0-9a-z]{6} f=b/.test(L), 'log: shell start with A/B/f hashes');
check(/ shell leave reason=portrait \d+x\d+ orient=\S+ vis=visible/.test(L), 'log: shell leave with reason, size, orientation, visibility');
check(/ normal trySplit auto reused=true/.test(L), 'log: trySplit auto reused=true');
check(/ normal trySplit auto reused=false/.test(L), 'log: trySplit auto reused=false (the first split)');
check(/ shell visibilitychange hidden/.test(L) && / shell visibilitychange visible/.test(L), 'log: shell visibilitychange');
check(/ pane-[ab] start /.test(L), 'log: pane start');
check(logPart.length <= 40 && logPart.length > 5, 'log is a short ring buffer', logPart.length);
check(!/session_S0\d/.test(L) && !/S0[12]/.test(L), 'split log has no raw session id');
check(!/session_S0\d/.test(await page.evaluate(() => localStorage.getItem('kbd-claude.splitlog'))), 'localStorage log has no raw session id');
check(/session_[0-9a-z]{6}/.test(L) && !/session_…/.test(L), 'hashes are session_<6 chars>');

/* ===== 4. navigating elsewhere in single view: a new pair ===== */
await page.goto('https://claude.ai' + S(3));
await page.waitForFunction(() => window.__fx && document.querySelector('[data-kbd][data-mode]'));
await page.evaluate(() => sessionStorage.removeItem('kbd-claude.stay-single'));
await rotate(LAND);
check(await waitUrl((u) => u.search.includes('kbd-split=')), 'S3 in landscape: split');
check((await qs('kbd-split')).startsWith(S(3) + ','), 'new pair: A = S3', await qs('kbd-split'));
eq(await qs('f'), 'a', 'new pair: f=a');
check(await qs('kbd-split') !== pair, 'not the saved pair');

/* ===== 5. C-w o stays single ===== */
check(await bothBooted(), 'panes booted (S3)');
await waitMode(pane('a'), 'INS'); await press('Escape'); await waitMode(pane('a'), 'NOR');
await press('Control+w'); await press('o', 300);
check(await waitUrl((u) => !u.search.includes('kbd-split=')), 'C-w o: back to one screen');
await rotate(PORTRAIT); await sleep(300); await rotate(LAND);
await sleep(1500);
check(!(await isShell()), 'C-w o: stays single after a rotation round trip');
check(await page.evaluate(() => sessionStorage.getItem('kbd-claude.split-pair')) === null, 'C-w o forgets the saved pair');

/* ===== 6. a shell reload is noted in the split log ===== */
await startSingle(2, 1, [5, 3]);
await rotate(LAND);
check(await waitUrl((u) => u.search.includes('kbd-split=')), 'shell again');
check(await bothBooted(), 'panes booted');
await sleep(300);
const slogText = async () => (await page.evaluate(() => localStorage.getItem('kbd-claude.splitlog'))) || '';
const noticed = async () => ((await slogText()).match(/reload-noticed/g) || []).length;
const n0 = await noticed();
eq(n0, 0, 'a normal shell start (nav=navigate) notes no reload');
await page.reload({ waitUntil: 'commit' });
await sleep(1200);
check((await noticed()) === n0 + 1 && /the shell was reloaded/.test(await slogText()), 'shell reload: noted in the split log', await noticed());
check(/shell start nav=reload/.test(await slogText()), 'the split log holds nav=reload');
check(!/session_S0\d/.test(await slogText()), 'the split log has no raw session id');

/* ===== 7. a pane reloads itself: logged, and the shell URL mirrors the pane's path ===== */
check(await bothBooted(), 'panes booted after the shell reload');
await sleep(5300); // the shell must be older than 5 s
const n1 = await noticed();
await pane('a').evaluate(() => location.reload());
await sleep(1500);
check(await bothBooted(), 'pane a is back');
check((await noticed()) === n1 + 1 && /pane a reloaded by itself/.test(await slogText()), 'pane self-reload: noted in the split log', (await noticed()) - n1);
check(/pane-a pane-reload the iframe loaded while its shell is \d+s old nav=reload/.test((await page.evaluate(() => localStorage.getItem('kbd-claude.splitlog'))).split('"').join('')) || (await page.evaluate(() => localStorage.getItem('kbd-claude.splitlog'))).includes('pane-reload'), 'log: pane-reload');
eq(await qs('kbd-split'), `${S(1)},${S(2)}`, 'after the pane reload the shell URL is unchanged');
// the pane comes back with a different path than the shell has: the mirror follows
await pane('b').evaluate(() => { location.href = '/code/session_S04'; });
check(await waitUrl((u) => (u.searchParams.get('kbd-split') || '').endsWith(',' + S(4))), 'pane b loads another session: the shell mirrors it', page.url());
await pane('a').evaluate(() => location.reload());
await sleep(1200);
check(await bothBooted(), 'panes booted');
eq(await qs('kbd-split'), `${S(1)},${S(4)}`, 'pane a reload keeps pane b path in the mirror');

await browser.close();
console.log(`\n${ok}/${ok + ng} passed (${((100 * ok) / (ok + ng)).toFixed(1)}%)`);
process.exit(ng ? 1 : 0);
