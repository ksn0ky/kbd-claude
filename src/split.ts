/*
 * Landscape two-pane view (docs/USERSCRIPT.md section 10). Three roles for the same script:
 *  - normal: the usual page. In landscape on /code it reopens itself as the shell.
 *  - shell:  the top page of /code?kbd-split=A,B&f=a. Two same-origin iframes (the panes) side by side; the official app is
 *            never started here. It remembers the active pane and each pane's path (mirrored into its own URL).
 *  - pane:   an iframe of the shell. The normal script runs; it talks to the shell by postMessage.
 * Every message carries {kbd:'kbd-split'}; both sides check event.origin and the source window.
 */
import { killAppBanner, sweep as sweepBanner } from './banner';
import { composer, composerEmpty } from './dom';
import { refreshChip } from './mode';
import { settleMode } from './nav';
import { previousPath } from './pins';
import { hp, logLifecycle, navType, setLogRole, slog, splitLogLines, viewFacts } from './splitlog';
import { startZoomGuard } from './touch';
import { mk, setPaneInactive, toast } from './ui';

type Id = 'a' | 'b';
export type Role = 'normal' | 'shell' | 'pane' | 'frame';

const TAG = 'kbd-split';
const NO_UL = '#no_universal_links';
const STAY_KEY = 'kbd-claude.stay-single';
const STABLE_MS = 400;
const HELLO_MS = 8000;
const GRACE_MS = 1500; // after the page is visible again, orientation is not trusted for this long
const PAIR_KEY = 'kbd-claude.split-pair';
const PAIR_TTL_MS = 30 * 60 * 1000;
const PANE_OLD_MS = 5000;
const MIN_W = 600;
const Z = '2147483647';
const SIDE: Record<Id, string> = { a: '左', b: '右' };

const hasSplit = (s: string): boolean => /[?&]kbd-split=/.test(s);
function computeRole(): Role {
  if (window === window.top) return hasSplit(location.search) ? 'shell' : 'normal';
  try {
    if (hasSplit(window.top!.location.search) && /^kbd-pane-[ab]$/.test(window.name)) return 'pane';
  } catch { /* cross-origin top */ }
  return 'frame';
}
export const role: Role = computeRole();
setLogRole(role === 'pane' ? 'pane-' + window.name.slice(-1) : role);
const myId = (): Id | null => (role === 'pane' ? (window.name.slice(-1) as Id) : null);
/** "pane-a" / "pane-b" inside a pane, else "" (dump file names). */
export const paneName = (): string => (role === 'pane' ? 'pane-' + myId() : '');

const OK_PATH = /^\/code(\/[A-Za-z0-9_\-./]*)?$/;
const cleanPath = (p: unknown): string => (typeof p === 'string' && OK_PATH.test(p) && !p.includes('..') ? p : '/code');
const enc = (p: string): string => encodeURIComponent(p).replace(/%2F/g, '/');
const splitUrl = (a: string, b: string, f: string): string => `/code?kbd-split=${enc(a)},${enc(b)}&f=${f}`;

const isLandscape = (): boolean => matchMedia('(orientation: landscape)').matches && innerWidth >= MIN_W;
/** Auto split only on a phone: the screen's short side is under 500 px (iPad / desktop screens are 700+). C-w v still works anywhere. */
const PHONE_MAX = 500;
const isPhone = (): boolean => Math.min(screen.width, screen.height) < PHONE_MAX;
const stayFlag = (): boolean => { try { return sessionStorage.getItem(STAY_KEY) === '1'; } catch { return false; } };
function setStay(on: boolean): void { try { if (on) sessionStorage.setItem(STAY_KEY, '1'); else sessionStorage.removeItem(STAY_KEY); } catch { /* no storage */ } }

interface Pair { a: string; b: string; f: Id; at: number }
/** The pair the shell had when it left because of portrait: sessionStorage, so it is per tab. */
function savePair(): void {
  try { sessionStorage.setItem(PAIR_KEY, JSON.stringify({ a: sh.path.a, b: sh.path.b, f: sh.active, at: Date.now() })); } catch { /* no storage */ }
}
function clearPair(): void { try { sessionStorage.removeItem(PAIR_KEY); } catch { /* no storage */ } }
/** The saved pair, if it is fresh and `here` is its active pane's path (i.e. we are looking at the same session as when we left). */
function savedPairFor(here: string): Pair | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(PAIR_KEY) || 'null') as Pair | null;
    if (!v || typeof v.at !== 'number' || Date.now() - v.at > PAIR_TTL_MS || (v.f !== 'a' && v.f !== 'b')) return null;
    const a = cleanPath(v.a), b = cleanPath(v.b);
    return (v.f === 'a' ? a : b) === here ? { a, b, f: v.f, at: v.at } : null;
  } catch { return null; }
}

/** Orientation watcher shared by the normal page and the shell. Changes while the page is hidden (lock screen, app switcher, Control Centre)
 * are ignored; after the page is visible again (visibilitychange / bfcache pageshow) nothing is decided for GRACE_MS. */
function watchOrientation(onStable: (rearm: (ms: number) => void) => void): void {
  const mq = matchMedia('(orientation: landscape)');
  let t = 0, quietUntil = 0;
  const visible = (): boolean => document.visibilityState === 'visible';
  const arm = (ms: number): void => { clearTimeout(t); t = window.setTimeout(fire, ms); };
  const fire = (): void => {
    if (!visible()) return;
    const wait = quietUntil - Date.now();
    if (wait > 0) { arm(wait + 20); return; }
    onStable(arm);
  };
  let lastIgnored = '';
  const changed = (): void => {
    if (visible()) { arm(STABLE_MS); return; }
    clearTimeout(t);
    const f = viewFacts();
    if (f !== lastIgnored) { lastIgnored = f; slog('orientation change ignored (page hidden)', f); }
  };
  const back = (): void => { quietUntil = Date.now() + GRACE_MS; arm(GRACE_MS + 20); };
  mq.addEventListener?.('change', changed);
  addEventListener('resize', changed);
  document.addEventListener('visibilitychange', () => { if (visible()) back(); else clearTimeout(t); });
  addEventListener('pageshow', (e) => { if ((e as PageTransitionEvent).persisted) back(); });
  if (visible()) arm(STABLE_MS);
}

interface ShellState { active: Id; hello: Record<Id, boolean>; noHello: Id[]; info?: string }
const isMsg = (e: MessageEvent): boolean => e.origin === location.origin && !!e.data && e.data.kbd === TAG;

/* ================= normal page: go to the shell ================= */

let watchStart = 0;

/** Reopen this /code page as the shell. `manual` (C-w v) ignores the stay-single flag and a draft. */
export function trySplit(manual: boolean): void {
  if (role !== 'normal') return;
  if (!/^\/code(\/|$)/.test(location.pathname)) { if (manual) toast('/code のページで使えます'); return; }
  if (!manual && stayFlag()) return;
  if (manual && !isLandscape()) { toast('端末を横向きにしてください'); return; }
  if (!manual && !composerEmpty()) { toast('下書きがあるので 2 画面にしません（C-w v で切替）', 3200); return; }
  if (manual) setStay(false);
  const here = location.pathname;
  const saved = savedPairFor(here);
  if (saved) {
    slog('trySplit', `${manual ? 'manual' : 'auto'} reused=true a=${hp(saved.a)} b=${hp(saved.b)} f=${saved.f}`);
    location.replace(splitUrl(saved.a, saved.b, saved.f));
    return;
  }
  const cur = /^\/code\/session_/.test(here) ? here : null;
  const other = previousPath(cur) || '/code';
  const b = other === here ? '/code' : other;
  slog('trySplit', `${manual ? 'manual' : 'auto'} reused=false a=${hp(here)} b=${hp(b)} f=a`);
  location.replace(splitUrl(here, b, 'a'));
}

export function startSplitWatch(): void {
  if (role !== 'normal' || !isPhone()) return;
  watchStart = Date.now();
  logLifecycle();
  watchOrientation(function again(rearm) {
    if (!isLandscape()) return;
    // right after a load the app may not have drawn its composer (and a draft) yet: give it a few seconds
    if (/^\/code(\/|$)/.test(location.pathname) && !composer() && Date.now() - watchStart < 5000) { rearm(300); return; }
    trySplit(false);
  });
}

/* ================= shell ================= */

const sh = {
  active: 'a' as Id,
  path: { a: '/code', b: '/code' } as Record<Id, string>,
  hello: { a: false, b: false } as Record<Id, boolean>,
  noHello: [] as Id[],
  frames: {} as Partial<Record<Id, HTMLIFrameElement>>,
  bannerPre: 0, // banner metas removed before window.stop() (Safari reads the meta when loading stops)
  stopped: false,
};
const other = (id: Id): Id => (id === 'a' ? 'b' : 'a');
const shellState = (): ShellState => ({ active: sh.active, hello: { ...sh.hello }, noHello: sh.noHello.slice(), info: shellInfo() });

/* Safe areas: viewport-fit=cover, the full inset only on the Dynamic Island side, a third (the rounded corner) on the other. */
let rootEl: HTMLElement | null = null;
const orientType = (): string => { try { return screen.orientation?.type || ''; } catch { return ''; } };
function islandSide(): 'left' | 'right' | '' {
  const t = orientType();
  return t === 'landscape-primary' ? 'left' : t === 'landscape-secondary' ? 'right' : '';
}
function fitSafeArea(): void {
  if (!rootEl) return;
  const side = islandSide();
  const full = (s: string) => `env(safe-area-inset-${s})`;
  const part = (s: string) => `calc(env(safe-area-inset-${s}) / 3)`;
  rootEl.style.paddingLeft = side === 'right' ? part('left') : full('left');
  rootEl.style.paddingRight = side === 'left' ? part('right') : full('right');
  rootEl.dataset.island = side || 'unknown';
}
function shellInfo(): string {
  const r = rootEl ? getComputedStyle(rootEl) : null;
  return `banner removed before stop=${sh.bannerPre} stopped=${sh.stopped} orientation=${orientType() || '-'} island=${islandSide() || '?'} pad L/R=${r ? `${r.paddingLeft}/${r.paddingRight}` : '-'} inner=${innerWidth}x${innerHeight}`;
}
const idOf = (w: MessageEventSource | null): Id | null => (w && sh.frames.a?.contentWindow === w ? 'a' : w && sh.frames.b?.contentWindow === w ? 'b' : null);

function mirror(): void {
  try { history.replaceState(null, '', splitUrl(sh.path.a, sh.path.b, sh.active)); } catch { /* sandboxed */ }
}
function post(id: Id, type: 'focus' | 'blurred', settle: boolean): void {
  sh.frames[id]?.contentWindow?.postMessage({ kbd: TAG, type, settle, state: shellState() }, location.origin);
}
/** Tell both panes who is active. The pane `settleId` also runs its settle/focus-composer logic. */
function sync(settleId?: Id): void {
  for (const id of ['a', 'b'] as Id[]) post(id, id === sh.active ? 'focus' : 'blurred', id === settleId);
}
function activate(id: Id): void {
  sh.active = id;
  try { sh.frames[id]?.contentWindow?.focus(); } catch { /* ignore */ }
  sync(id);
  mirror();
}
function leave(sticky: boolean, reason: string): void {
  if (sticky) { setStay(true); clearPair(); } else savePair();
  slog('leave', `reason=${reason} ${viewFacts()} a=${hp(sh.path.a)} b=${hp(sh.path.b)} f=${sh.active}`);
  location.replace(sh.path[sh.active] + NO_UL);
}

function onShellMessage(e: MessageEvent): void {
  if (!isMsg(e)) return;
  const id = idOf(e.source);
  if (!id) return;
  const d = e.data as { type: string; path?: unknown; dir?: string };
  switch (d.type) {
    case 'hello':
      sh.hello[id] = true;
      sh.noHello = sh.noHello.filter((x) => x !== id);
      if (d.path) {
        const np = cleanPath(d.path);
        if (np !== sh.path[id]) slog('hello', `pane-${id} path differs from the shell's: ${hp(sh.path[id])} -> ${hp(np)}`);
        sh.path[id] = np;
      }
      if (id === sh.active) { try { sh.frames[id]?.contentWindow?.focus(); } catch { /* ignore */ } }
      sync();
      mirror();
      break;
    case 'path':
      sh.path[id] = cleanPath(d.path);
      mirror();
      break;
    case 'active':
      if (sh.active !== id) { sh.active = id; sync(); mirror(); }
      break;
    case 'pane':
      if (d.dir === 'left' || d.dir === 'right') activate(d.dir === 'left' ? 'a' : 'b');
      else if (d.dir === 'other') activate(sh.active === 'a' ? 'b' : 'a');
      break;
    case 'only':
      leave(true, 'C-w o');
      break;
  }
}

export function startShell(): void {
  const q = new URLSearchParams(location.search);
  const [pa, pb] = (q.get('kbd-split') || '').split(',');
  sh.path = { a: cleanPath(pa), b: cleanPath(pb) };
  sh.active = q.get('f') === 'b' ? 'b' : 'a';

  let body: HTMLElement;
  if (document.readyState === 'loading') {
    // Injected in time: stop the official app before it runs (saves a third copy of it in memory) and take the document over.
    // The app-banner meta goes first: Safari looks at it when loading stops, so removing it after stop() is too late.
    sh.bannerPre = sweepBanner(document);
    try { window.stop(); sh.stopped = true; } catch { /* ignore */ }
    const html = document.documentElement || document.appendChild(document.createElement('html'));
    const head = document.createElement('head');
    body = document.createElement('body');
    html.replaceChildren(head, body);
    const vp = document.createElement('meta');
    vp.name = 'viewport';
    vp.content = 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover';
    head.appendChild(vp);
    document.title = 'kbd-claude';
    body.style.cssText = 'margin:0;background:#000;overflow:hidden';
  } else {
    // Too late to stop the app: hide it and cover it.
    body = document.body;
    for (const c of Array.from(body.children)) (c as HTMLElement).style.display = 'none';
  }
  killAppBanner(false); // keep any re-added banner meta out (never reloads the shell)
  startZoomGuard();

  const root = mk('div', `position:fixed;inset:0;z-index:${Z};display:flex;background:#000`);
  const frameEl = (id: Id): HTMLIFrameElement => {
    const f = mk('iframe', 'flex:1 1 0;min-width:0;height:100%;border:0;background:#fff');
    f.name = `kbd-pane-${id}`;
    f.setAttribute('allow', 'clipboard-write; clipboard-read');
    f.src = sh.path[id] + NO_UL;
    sh.frames[id] = f;
    return f;
  };
  root.append(frameEl('a'), mk('div', 'flex:none;width:1px;background:#444'), frameEl('b'));
  body.appendChild(root);
  rootEl = root;
  root.setAttribute('data-kbd-shell', '');
  fitSafeArea();
  try { screen.orientation?.addEventListener('change', fitSafeArea); } catch { /* old Safari */ }
  addEventListener('resize', fitSafeArea);

  window.addEventListener('message', onShellMessage);
  // back to one screen once the phone has stayed upright for 400 ms
  // (changes while the page is hidden, and for 1.5 s after it is visible again, do not count: see watchOrientation)
  logLifecycle();
  watchOrientation(() => { if (!isLandscape()) leave(false, 'portrait'); });

  if (navType() === 'reload') autoSplitDump('the shell was reloaded');

  setTimeout(() => {
    for (const id of ['a', 'b'] as Id[]) if (!sh.hello[id]) sh.noHello.push(id);
    if (!sh.noHello.length) return;
    toast(`${sh.noHello.map((i) => SIDE[i]).join('と')}の画面にスクリプトが入っていません`, 5000);
  }, HELLO_MS);
}

/* ================= pane ================= */

const pane = { active: null as boolean | null, shell: null as ShellState | null, lastPath: '' };
/** True once the shell has said this pane is not the active one. */
export const paneInactive = (): boolean => role === 'pane' && pane.active === false;

function toShell(type: string, extra: Record<string, unknown> = {}): void {
  if (role !== 'pane') return;
  try { parent.postMessage({ kbd: TAG, type, ...extra }, location.origin); } catch { /* ignore */ }
}
function setActive(v: boolean): void {
  pane.active = v;
  setPaneInactive(!v);
  if (document.body) refreshChip();
}
/** The user touched or typed in this pane: it is the active one now. */
function claim(): void {
  if (pane.active === true) return;
  setActive(true);
  toShell('active');
}

export function notifyPath(): void {
  if (role !== 'pane' || location.pathname === pane.lastPath) return;
  pane.lastPath = location.pathname;
  toShell('path', { path: location.pathname });
}

export function startPane(): void {
  let age = -1;
  try { age = Math.round(Date.now() - parent.performance.timeOrigin); } catch { /* cross-origin */ }
  if (age > PANE_OLD_MS) {
    slog('pane-reload', `the iframe loaded while its shell is ${Math.round(age / 1000)}s old nav=${navType()}`);
    if (navType() === 'reload' || navType() === 'back_forward') autoSplitDump(`pane ${window.name.slice(-1)} reloaded by itself (nav=${navType()}, shell age ${Math.round(age / 1000)}s)`);
  }
  addEventListener('message', (e: MessageEvent) => {
    if (e.source !== parent || !isMsg(e)) return;
    const d = e.data as { type: string; settle?: boolean; state?: ShellState };
    if (d.state) pane.shell = d.state;
    if (d.type === 'focus') {
      setActive(true);
      if (d.settle) { settleMode(); refreshChip(); }
    } else if (d.type === 'blurred') setActive(false);
  });
  for (const type of ['pointerdown', 'touchstart', 'keydown']) addEventListener(type, (e) => { if (e.isTrusted) claim(); }, true);
  addEventListener('focus', claim);
  pane.lastPath = location.pathname;
  toShell('hello', { path: location.pathname });
}

/** Page start for the split log (called once per frame from main.ts). */
export function logStart(): void {
  if (role === 'normal' && !isPhone()) return;
  let extra = '';
  try {
    const q = new URLSearchParams((role === 'shell' ? window : window.top!).location.search);
    const [pa, pb] = (q.get('kbd-split') || '').split(',');
    if (pa) extra = ` shell a=${hp(cleanPath(pa))} b=${hp(cleanPath(pb))} f=${q.get('f') || '-'}`;
  } catch { /* cross-origin top */ }
  slog('start', `nav=${navType()} path=${hp(location.pathname)}${extra}`);
}

/** A reload nobody asked for: noted in the split log (shown by the `D` dump). */
function autoSplitDump(why: string): void {
  slog('reload-noticed', why);
}

/* ================= keys ================= */

/** Ask the shell to move the keyboard to a pane. False (and nothing sent) outside a split; `quiet` skips the toast. */
export function splitPane(dir: 'left' | 'right' | 'other', quiet = false): boolean {
  if (role !== 'pane') { if (!quiet) toast('2 画面ではありません'); return false; }
  toShell('pane', { dir });
  return true;
}
export function splitOnly(): void {
  if (role === 'pane') { toShell('only'); return; }
  if (role === 'shell') return;
  setStay(true);
  toast(role === 'normal' ? '1 画面のままにします（C-w v で 2 画面）' : '2 画面ではありません');
}
export function splitNow(): void {
  if (role === 'pane') { toast('すでに 2 画面です'); return; }
  trySplit(true);
}

/** The dump's `split:` line: role, who said hello, the active pane, document focus. */
export function splitLine(): string {
  const focus = `hasFocus=${document.hasFocus()}`;
  if (role === 'shell') {
    return `split: role=shell active=${sh.active} hello a=${sh.hello.a} b=${sh.hello.b} noHello=[${sh.noHello}] paths a=${hp(sh.path.a)} b=${hp(sh.path.b)} ${focus}; ${shellInfo()}`;
  }
  if (role === 'pane') {
    const s = pane.shell;
    return `split: role=pane-${myId()} active=${pane.active} shell replied=${!!s}${s ? ` (active=${s.active} hello a=${s.hello.a} b=${s.hello.b} noHello=[${s.noHello}]; shell: ${s.info || '-'})` : ''} ${focus}`;
  }
  return `split: role=${role} landscape=${isLandscape()} stay-single=${stayFlag()} ${focus}`;
}
