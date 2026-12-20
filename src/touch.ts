/*
 * Touch layer (docs/TOUCH.md): swipe right opens the session list, swipe left closes it, and the official sheet
 * follows the finger. The sheet is moved with the CSS `translate` property only (it composes with the page's own
 * transform) and every inline style we touch is restored exactly. Also: the page-level scroll guard (no jiggle).
 * Our own nodes (dim layer, edge peek) live under <body> as fixed data-kbd elements, never inside the page's tree.
 */
import { OURS, hScrollable, isEditable, isOurs, popupBesidesSidebar, sidebar, sidebarClose, sidebarOpen, sidebarTrigger } from './dom';
import { startSkin } from './skin';

export const touchStats = { resets: 0, opened: 0, closed: 0, cancelled: 0 };

const EDGE = 24; // px: Safari owns edge swipes (history)
const LOCK_PX = 10;
const LONG_MS = 350;
const RATIO = 1.0; // a slanted thumb swipe still counts as horizontal
const FRACTION = 0.18; // ~63 px on a 350 px iPhone
const V_MIN = 0.3; // px/ms: a light flick
const D_MIN = 24;
const V_WINDOW = 80; // ms
const ANIM_MS = 160;
const WAIT_MS = 600; // for data-side-sheet to flip after our click, then everything is cleaned up regardless
const BACKSTOP_MS = 1500; // nothing may stay stuck, whatever happens
const IDLE_MS = 5000; // a locked drag without any touch event for this long is cancelled
const Z = '2147483646';

type Kind = 'open' | 'close';
const frames2 = (fn: () => void) => requestAnimationFrame(() => requestAnimationFrame(fn));

/** The moving picture of one gesture: the sheet's `translate` (or an edge peek) plus the dim layer. */
class Visual {
  private saved = new Map<string, [string, string]>();
  private attr: string | null;
  private dim: HTMLElement;
  private peek: HTMLElement | null = null;
  readonly W: number;
  private baseRight: number;

  constructor(private sheet: HTMLElement, readonly kind: Kind) {
    this.attr = sheet.getAttribute('style');
    const r = sheet.getBoundingClientRect();
    this.W = r.width > 50 ? r.width : innerWidth;
    this.baseRight = r.width > 50 ? r.right : (kind === 'open' ? 0 : this.W);
    const cs = getComputedStyle(sheet);
    const unpainted = cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity) === 0;
    this.dim = document.createElement('div');
    this.dim.setAttribute(OURS, '');
    this.dim.setAttribute('data-kbd-dim', '');
    this.dim.style.cssText = `position:fixed;top:0;bottom:0;right:0;left:${this.baseRight}px;background:#000;opacity:0;pointer-events:none;z-index:${Z}`;
    document.body.appendChild(this.dim);
    if (kind === 'open' && unpainted) {
      this.peek = document.createElement('div');
      this.peek.setAttribute(OURS, '');
      this.peek.setAttribute('data-kbd-peek', '');
      this.peek.style.cssText = `position:fixed;left:0;top:0;bottom:0;width:0;overflow:hidden;background:#1c1c1e;color:#eee;z-index:${Z};` +
        'font:600 15px -apple-system,system-ui,sans-serif;white-space:nowrap;pointer-events:none';
      const label = document.createElement('div');
      label.textContent = '≡ 一覧';
      label.style.cssText = 'padding:calc(env(safe-area-inset-top,0px) + 18px) 16px';
      this.peek.appendChild(label);
      document.body.appendChild(this.peek);
    } else this.freeze();
  }

  get usesPeek(): boolean { return !!this.peek; }

  private put(prop: string, value: string): void {
    if (!this.saved.has(prop)) this.saved.set(prop, [this.sheet.style.getPropertyValue(prop), this.sheet.style.getPropertyPriority(prop)]);
    this.sheet.style.setProperty(prop, value);
  }
  /** The page's own transition must not fight our `translate` (and must not animate our removal). */
  freeze(): void { this.put('transition', 'none'); this.put('translate', this.sheet.style.getPropertyValue('translate') || '0px 0'); }

  private clamp(x: number): number { return this.kind === 'open' ? Math.max(0, Math.min(this.W, x)) : Math.max(-this.W, Math.min(0, x)); }

  set(x: number): void {
    x = this.clamp(x);
    const progress = this.kind === 'open' ? x / this.W : 1 + x / this.W;
    if (this.peek) this.peek.style.width = `${x}px`;
    else this.put('translate', `${x}px 0`);
    this.dim.style.left = `${this.baseRight + x}px`;
    this.dim.style.opacity = String(0.25 * Math.max(0, Math.min(1, progress)));
  }

  /** Animate to x, then call done (a timer, not transitionend: nothing can wait forever). */
  anim(x: number, done: () => void): void {
    const t = `${ANIM_MS}ms ease-out`;
    void this.sheet.offsetWidth; // the drag's last value is the "before" of the transition
    this.dim.style.transition = `opacity ${t}, left ${t}`;
    if (this.peek) this.peek.style.transition = `width ${t}`;
    else this.put('transition', `translate ${t}`);
    this.set(x);
    setTimeout(done, ANIM_MS + 30);
  }

  /** Remove everything that is visible: translate, peek, dim. The sheet keeps `transition: none` until restore(). */
  release(): void {
    this.dim.remove();
    this.peek?.remove();
    const t = this.saved.get('translate');
    if (t) { this.restoreProp('translate', t); this.saved.delete('translate'); }
  }

  private restoreProp(prop: string, [v, p]: [string, string]): void {
    if (v) this.sheet.style.setProperty(prop, v, p); else this.sheet.style.removeProperty(prop);
  }

  /** Put every inline style back exactly as it was (also the attribute: absent stays absent). */
  restore(): void {
    this.release();
    for (const [prop, val] of this.saved) this.restoreProp(prop, val);
    this.saved.clear();
    if (this.attr === null && this.sheet.getAttribute('style') === '') this.sheet.removeAttribute('style');
  }
}

interface Gesture { kind: Kind; id: number; x0: number; y0: number; t0: number; dx: number; samples: { t: number; x: number }[]; vis: Visual | null }

let phase: 'idle' | 'candidate' | 'locked' | 'animating' = 'idle';
let g: Gesture | null = null;
let backstop = 0, idleTimer = 0;
let cleanups: Array<() => void> = [];

function idle(): void {
  clearTimeout(backstop);
  clearTimeout(idleTimer);
  cleanups.forEach((f) => f());
  cleanups = [];
  phase = 'idle';
  g = null;
}

/** Everything back to normal, right now. */
function forceCleanup(): void {
  g?.vis?.restore();
  idle();
}

function abandon(): void { if (phase === 'candidate') idle(); }

function onStart(e: TouchEvent): void {
  if (phase !== 'idle') {
    if (e.touches.length > 1 && (phase === 'candidate' || phase === 'locked')) cancelGesture();
    return;
  }
  if (e.touches.length !== 1) return;
  const t = e.touches[0];
  const target = e.target;
  if (!(target instanceof Element)) return;
  if (t.clientX < EDGE || t.clientX > innerWidth - EDGE) return;
  if (isOurs(target) || isEditable(target) || hScrollable(target) || popupBesidesSidebar()) return;
  const sel = getSelection();
  if (sel && !sel.isCollapsed && sel.toString() !== '') return;
  if (!sidebar()) return;
  const kind: Kind = sidebarOpen() ? 'close' : 'open';
  if (!(kind === 'open' ? sidebarTrigger() : sidebarClose())) return;
  g = { kind, id: t.identifier, x0: t.clientX, y0: t.clientY, t0: e.timeStamp, dx: 0, samples: [{ t: e.timeStamp, x: t.clientX }], vis: null };
  phase = 'candidate';
  backstop = window.setTimeout(forceCleanup, 60000); // a candidate whose touchend never came
}

function find(list: TouchList): Touch | null {
  for (let i = 0; i < list.length; i++) if (g && list[i].identifier === g.id) return list[i];
  return null;
}

function armIdle(): void {
  clearTimeout(idleTimer);
  idleTimer = window.setTimeout(cancelGesture, IDLE_MS);
}

function onMove(e: TouchEvent): void {
  if (!g || (phase !== 'candidate' && phase !== 'locked')) return;
  const t = find(e.touches);
  if (!t) return;
  const dx = t.clientX - g.x0, dy = t.clientY - g.y0;
  g.samples.push({ t: e.timeStamp, x: t.clientX });
  if (g.samples.length > 12) g.samples.shift();
  if (phase === 'candidate') {
    if (Math.max(Math.abs(dx), Math.abs(dy)) < LOCK_PX) return;
    if (e.timeStamp - g.t0 > LONG_MS) return abandon(); // long press: selection, row drag
    if (!(Math.abs(dx) > RATIO * Math.abs(dy))) return abandon(); // vertical: the page scrolls
    if (g.kind === 'open' ? dx <= 0 : dx >= 0) return abandon(); // no action in that direction
    const sheet = sidebar();
    if (!sheet) return abandon();
    g.vis = new Visual(sheet, g.kind);
    phase = 'locked';
    clearTimeout(backstop);
  }
  if (e.cancelable) e.preventDefault();
  g.dx = dx;
  g.vis!.set(dx);
  armIdle();
}

/** Signed px/ms over the last ~80 ms of finger movement (0 when the finger rested before lifting). */
function velocity(gs: Gesture, endT: number): number {
  const s = gs.samples, last = s[s.length - 1];
  if (endT - last.t > V_WINDOW) return 0;
  let i = s.length - 1;
  while (i > 0 && last.t - s[i - 1].t <= V_WINDOW) i--;
  if (i === s.length - 1 && s.length > 1) i--;
  const dt = last.t - s[i].t;
  return dt > 0 ? (last.x - s[i].x) / dt : 0;
}

function onEnd(e: TouchEvent): void {
  if (!g) return;
  if (phase === 'candidate') { if (find(e.changedTouches)) idle(); return; }
  if (phase !== 'locked' || !find(e.changedTouches)) return;
  const gs = g;
  const dir = gs.kind === 'open' ? 1 : -1;
  const d = dir * gs.dx;
  const commit = d >= FRACTION * innerWidth || (dir * velocity(gs, e.timeStamp) >= V_MIN && d >= D_MIN);
  phase = 'animating';
  clearTimeout(idleTimer);
  backstop = window.setTimeout(forceCleanup, BACKSTOP_MS);
  if (commit) finish(gs); else springBack(gs);
}

function cancelGesture(): void {
  if (phase === 'candidate') { idle(); return; }
  if (phase !== 'locked' || !g) return;
  const gs = g;
  phase = 'animating';
  clearTimeout(idleTimer);
  backstop = window.setTimeout(forceCleanup, BACKSTOP_MS);
  springBack(gs);
}

function springBack(gs: Gesture): void {
  gs.vis!.anim(0, () => {
    if (g !== gs) return; // a force cleanup already ran
    gs.vis!.restore();
    touchStats.cancelled++;
    idle();
  });
}

/** Slide the rest of the way, then let the page do the real open/close in one step (no flash, no leftovers). */
function finish(gs: Gesture): void {
  const vis = gs.vis!;
  vis.anim(gs.kind === 'open' ? vis.W : -vis.W, () => {
    if (g !== gs) return;
    const sheet = sidebar();
    const want = gs.kind === 'open' ? 'open' : 'shut';
    const btn = gs.kind === 'open' ? sidebarTrigger() : sidebarClose();
    if (!sheet || !btn) { vis.restore(); touchStats.cancelled++; idle(); return; }
    vis.freeze(); // transition: none, so the page's own change lands without animating
    let over = false;
    const mo = new MutationObserver(() => { if (sheet.getAttribute('data-side-sheet') === want) end(true); });
    const timer = window.setTimeout(() => end(false), WAIT_MS);
    const end = (ok: boolean): void => {
      if (over) return;
      over = true;
      mo.disconnect();
      clearTimeout(timer);
      vis.release(); // same task as the page's change: no frame is painted in between
      if (ok) { if (gs.kind === 'open') touchStats.opened++; else touchStats.closed++; } else touchStats.cancelled++;
      frames2(() => { if (g !== gs) return; vis.restore(); idle(); });
    };
    mo.observe(sheet, { attributes: true, attributeFilter: ['data-side-sheet'] });
    if (sheet.getAttribute('data-side-sheet') === want) { end(true); return; }
    btn.click();
    if (sheet.getAttribute('data-side-sheet') === want) end(true);
  });
}

/** Open the sidebar sheet (as the trigger does) and call `then` once it is open. */
export function openSidebar(then: () => void): void {
  if (sidebarOpen()) { then(); return; }
  const sheet = sidebar(), btn = sidebarTrigger();
  if (!sheet || !btn) return;
  const mo = new MutationObserver(() => {
    if (!sidebarOpen()) return;
    mo.disconnect();
    clearTimeout(timer);
    requestAnimationFrame(then);
  });
  const timer = window.setTimeout(() => mo.disconnect(), WAIT_MS);
  mo.observe(sheet, { attributes: true, attributeFilter: ['data-side-sheet'] });
  btn.click();
}

// ---- no page-level jiggle ----
const softKeyboard = (): boolean => !!window.visualViewport && innerHeight - window.visualViewport.height > 150;
let scrollTimer = 0;
function onScroll(): void {
  clearTimeout(scrollTimer);
  scrollTimer = window.setTimeout(() => {
    if (!location.pathname.startsWith('/code')) return;
    // Only an on-screen keyboard may need the document offset. A hardware keyboard leaves the visual viewport
    // (almost) full height, and the composer is focused most of the time (INSERT is the default mode).
    if (isEditable(document.activeElement) && softKeyboard()) return;
    if (window.visualViewport && window.visualViewport.scale > 1.01) return; // pinch-zoomed by the user
    const se = document.scrollingElement;
    if (!se || (se.scrollTop === 0 && se.scrollLeft === 0)) return;
    window.scrollTo(0, 0);
    touchStats.resets++;
  }, 100);
}

/*
 * Focus zoom: iOS Safari zooms the page when an editable gets focus (our `i` from NORMAL does exactly that).
 * maximum-scale=1 in the viewport meta stops that automatic zoom; iOS still lets the user pinch-zoom.
 * The page may rewrite its viewport meta (client-side head updates), so it is re-applied when it changes.
 */
export const zoomGuard = { applied: 0, content: '' };
function fixViewport(): void {
  let m = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!m) {
    if (!document.head) return;
    m = document.createElement('meta');
    m.name = 'viewport';
    m.content = 'width=device-width, initial-scale=1';
    document.head.appendChild(m);
  }
  const parts = (m.content || '').split(',').map((x) => x.trim()).filter((x) => x && !/^maximum-scale\s*=/i.test(x));
  const want = parts.concat('maximum-scale=1').join(', ');
  if (m.content !== want) { m.content = want; zoomGuard.applied++; }
  zoomGuard.content = want;
}
export function startZoomGuard(): void {
  fixViewport();
  const mo = new MutationObserver(() => { if (!/maximum-scale\s*=\s*1(\D|$)/.test(document.querySelector('meta[name="viewport"]')?.getAttribute('content') || '')) fixViewport(); });
  if (document.head) mo.observe(document.head, { childList: true, subtree: true, attributes: true, attributeFilter: ['content'] });
}

export function startTouch(): void {
  startZoomGuard();
  document.addEventListener('touchstart', onStart, { capture: true, passive: true });
  document.addEventListener('touchmove', onMove, { capture: true, passive: false });
  document.addEventListener('touchend', onEnd, { capture: true, passive: true });
  document.addEventListener('touchcancel', cancelGesture, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden && phase !== 'idle') forceCleanup(); });
  window.addEventListener('scroll', onScroll, { passive: true });
  startSkin();
}
