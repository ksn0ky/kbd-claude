/* Session navigation: open a session (SPA click first, hard load as the fallback), pins, history, new session. */
import { stamp } from './activity';
import { askAway, enterAsk } from './ask';
import { card, composer, currentSessionPath, focusComposer, newSessionLink, sessionAnchor } from './dom';
import { pinIndex, previousPath, pinnedPaths, pushVisit, readyPins, setPinned } from './pins';
import { toast } from './ui';

const NO_UL = '#no_universal_links';
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function waitFor(pred: () => unknown, ms: number, step = 50): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (pred()) return true;
    await sleep(step);
  }
  return !!pred();
}

/** The default mode after arriving somewhere: a pending card -> ASK, else the composer (INS). */
export function settleMode(): void {
  if (card() && !askAway.has()) { if (enterAsk()) return; }
  focusComposer();
}

let navToken = 0;
let lastUserKey = 0;
addEventListener('keydown', (e) => { if (e.isTrusted) lastUserKey = Date.now(); }, true);

async function land(wantPath: string, token: number): Promise<void> {
  await waitFor(() => token === navToken && location.pathname === wantPath && (composer() || card()), 5000);
  if (token !== navToken || location.pathname !== wantPath) return;
  settleMode();
  const was = document.activeElement;
  const t0 = Date.now();
  setTimeout(() => { // the page may swap the composer a moment after the route change: redo it only if ours was swapped out and the user has not typed since
    const a = document.activeElement;
    if (token === navToken && location.pathname === wantPath && lastUserKey < t0 && was && was !== document.body && !was.isConnected && (!a || a === document.body)) settleMode();
  }, 500);
}

export function openSession(path: string): void {
  if (location.pathname === path) { navToken++; settleMode(); return; }
  const here = currentSessionPath();
  if (here) pushVisit(here); // so that C-w p works even before the observer has seen the switch
  pushVisit(path);
  const a = sessionAnchor(path);
  const token = ++navToken;
  if (!a) { location.assign(path + NO_UL); return; }
  const from = location.pathname;
  a.click();
  // the SPA did not react: hard load, but only if nothing else has navigated in the meantime
  setTimeout(() => { if (token === navToken && location.pathname === from) location.assign(path + NO_UL); }, 1500);
  void land(path, token);
}

export function newSession(): void {
  const a = newSessionLink();
  if (a) a.click(); else { location.assign('/code' + NO_UL); return; }
  void (async () => {
    await waitFor(() => /^\/code\/?$/.test(location.pathname) && composer(), 5000);
    focusComposer();
  })();
}

/* ---- pins (the official Pinned section, in its display order) ---- */

export async function pinStep(dir: 1 | -1): Promise<void> {
  await readyPins();
  const pins = pinnedPaths();
  if (!pins.length) { toast('ピンがありません（p でピン留め）'); return; }
  const i = pinIndex(currentSessionPath());
  const n = i < 0 ? (dir > 0 ? 0 : pins.length - 1) : (i + dir + pins.length) % pins.length;
  openSession(pins[n]);
}

export async function pinOpen(n: number): Promise<void> {
  await readyPins();
  const p = pinnedPaths()[n - 1];
  if (!p) { toast(`ピン ${n} はありません`); return; }
  openSession(p);
}

/** q: unpin the current session and open the pin that followed it (wrapping), or a new session when none remain. Moves only on success. */
export async function unpinAndNext(): Promise<void> {
  await readyPins();
  const cur = currentSessionPath();
  const i = pinIndex(cur);
  if (!cur || i < 0) { toast('このセッションはピンされていません'); return; }
  const pins = pinnedPaths();
  const head = pins[i];
  const rest = pins.filter((p) => p !== head);
  const next = rest.length ? rest[i % rest.length] : null; // decided before unpinning
  if (!(await setPinned(head, false))) return;
  toast('ピン解除');
  if (next) openSession(next); else newSession();
}

export function lastVisited(): void {
  const cur = currentSessionPath();
  const p = previousPath(cur);
  if (!p) { toast('前のセッションがありません'); return; }
  openSession(p);
}

/** Record the visit of the session shown now (history). Cheap; called from the observer. */
export function trackVisit(): void {
  const cur = currentSessionPath();
  if (!cur) return;
  pushVisit(cur);
  stamp(cur);
}
