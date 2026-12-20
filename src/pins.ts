/*
 * Pinning goes through claude.ai's own pins (the sidebar's "Pinned" section), so the pins are shared with the
 * app and other devices and keep the official order. Reading is plain DOM; changing a pin drives the row's
 * "More options" menu with synthetic presses. Also: the last-two-sessions history (paths only, localStorage).
 */
import {
  isPinnedOfficial, menuOf, openMenu, pinMenuItem, pinnedHeadOf, pinnedLinks, pinnedToggleIfCollapsed, rowMenuButton,
  sidebarClose, sidebarOpen, sidebarTrigger,
} from './dom';
import { toast } from './ui';


const HIST = 'kbd-claude.history';
const OLD_PINS = 'kbd-claude.pins';
try { localStorage.removeItem(OLD_PINS); } catch { /* blocked */ } // the old private pins are gone: the official ones are used

function load<T>(key: string, fallback: T): T {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null');
    return v ?? fallback;
  } catch { return fallback; }
}
function save(key: string, v: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage full or blocked */ }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function until(pred: () => unknown, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (pred()) return true; await sleep(30); }
  return !!pred();
}

/** One press, the way Base UI wants it (menus open on press-down): pointer + mouse down/up, then click. */
export function press(el: Element): void {
  const o = { bubbles: true, cancelable: true, composed: true, button: 0, view: window };
  const p = { ...o, pointerType: 'mouse', isPrimary: true, pointerId: 1 };
  el.dispatchEvent(new PointerEvent('pointerdown', { ...p, buttons: 1 }));
  el.dispatchEvent(new MouseEvent('mousedown', { ...o, buttons: 1 }));
  el.dispatchEvent(new PointerEvent('pointerup', { ...p, buttons: 0 }));
  el.dispatchEvent(new MouseEvent('mouseup', { ...o, buttons: 0 }));
  el.dispatchEvent(new MouseEvent('click', { ...o, buttons: 0 }));
}

/** The official pins, in display order (the Pinned section must be expanded: see readyPins). */
export const pinnedPaths = (): string[] => pinnedLinks().map((l) => l.path);
export const isPinned = (path: string): boolean => isPinnedOfficial(path);

/** Position of a session in the pins; a session nested under a pinned one counts as its head. -1 when not pinned. */
export function pinIndex(path: string | null): number {
  if (!path) return -1;
  const ps = pinnedPaths();
  const i = ps.indexOf(path);
  if (i >= 0) return i;
  const head = pinnedHeadOf(path);
  return head ? ps.indexOf(head) : -1;
}

/** Expand a collapsed Pinned section that shows nothing, so that its rows can be read. */
export async function readyPins(): Promise<void> {
  const b = pinnedToggleIfCollapsed();
  if (!b) return;
  press(b);
  await until(() => !pinnedToggleIfCollapsed() && pinnedLinks().length > 0, 1000);
}

let busy = false;
const FAIL = '公式のピン留めを操作できませんでした';

function closeMenu(menu: Element | null): void {
  const t = menu && menu.isConnected ? menu : openMenu();
  if (!t) return;
  for (const type of ['keydown', 'keyup']) {
    t.dispatchEvent(new KeyboardEvent(type, { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true, composed: true }));
  }
}

/** Failure: close the menu again and tell the user. Nothing is sent anywhere. */
async function fail(menu: HTMLElement | null, _why: string): Promise<void> {
  const m = menu || openMenu();
  closeMenu(m);
  toast(FAIL, 4000);
}

/**
 * Pin / unpin a session through its row menu. Resolves true when the Pinned section now reflects it.
 * One at a time; the sidebar is opened only if the menu would not open while it is shut, and shut again.
 */
export async function setPinned(path: string, on: boolean): Promise<boolean> {
  if (busy) { toast('処理中'); return false; }
  busy = true;
  const prevFocus = document.activeElement as HTMLElement | null;
  let openedSidebar = false;
  let menu: HTMLElement | null = null;
  let lastBtn: HTMLElement | null = null;
  try {
    await readyPins();
    if (isPinnedOfficial(path) === on) return true;
    let btn = rowMenuButton(path, !on);
    if (!btn) { await fail(null, 'no row menu button'); return false; }
    // the menu may be open yet not "rendered" (hidden with its anchor while the sidebar is shut): trust aria-controls too
    const menuNow = (): HTMLElement | null => openMenu() || (btn ? menuOf(btn) : null);
    lastBtn = btn;
    press(btn);
    if (!(await until(menuNow, 600)) && !sidebarOpen()) {
      const trig = sidebarTrigger();
      if (trig) {
        trig.click();
        openedSidebar = await until(sidebarOpen, 1000);
        btn = rowMenuButton(path, !on) || btn;
        if (!menuNow()) press(btn); // a trigger toggles: never press an open one again
        await until(menuNow, 600);
      }
    }
    menu = menuNow();
    if (!menu) { await fail(null, 'menu did not open'); return false; }
    const item = pinMenuItem(menu, on ? 'pin' : 'unpin');
    if (!item) { await fail(menu, `no ${on ? 'pin' : 'unpin'} item`); return false; }
    press(item);
    if (!(await until(() => isPinnedOfficial(path) === on, 2000))) { await fail(menuNow(), 'pinned list did not change'); return false; }
    return true;
  } finally {
    if (openedSidebar && sidebarOpen()) sidebarClose()?.click();
    await until(() => !openMenu() && !(lastBtn && menuOf(lastBtn)), 600);
    if (prevFocus && prevFocus.isConnected && prevFocus !== document.body) prevFocus.focus({ preventScroll: true });
    else (document.activeElement as HTMLElement | null)?.blur?.();
    busy = false;
  }
}

/** [current, previous]: the last two distinct session paths. */
export const getHistory = (): string[] => {
  const v = load<unknown>(HIST, []);
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
};
/** The session visited before `cur` (null = not on a session): what C-w p opens and what the right pane starts with. */
export function previousPath(cur: string | null): string | null {
  const h = getHistory();
  const p = cur ? (h[0] === cur ? h[1] : h[0]) : h[0];
  return p && p !== cur ? p : null;
}
export function pushVisit(path: string): void {
  const h = getHistory();
  if (h[0] === path) return;
  save(HIST, [path, h[0]].filter(Boolean));
}
