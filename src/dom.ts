/*
 * Every lookup into the official claude.ai page lives here: when their markup changes, only this file changes.
 * Selectors come from the analysed dumps (docs/USERSCRIPT.md section 1). Our own elements carry data-kbd.
 */

/** Our own elements carry data-kbd and are never treated as part of the page. */
export const OURS = 'data-kbd';
export const isOurs = (el: Element | null): boolean => !!el && !!el.closest(`[${OURS}]`);

const NON_TEXT_INPUT = new Set(['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'color', 'file', 'image', 'hidden']);

/** True for anything that takes typed text (textarea, text-like input, contenteditable / ProseMirror). */
export function isEditable(el: Element | null): boolean {
  if (!el || isOurs(el)) return false;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement) return !NON_TEXT_INPUT.has(el.type) && !el.readOnly && !el.disabled;
  return el instanceof HTMLElement && el.isContentEditable;
}

/** Has a box and is actually painted (not display:none / visibility:hidden / opacity:0), wherever it is. */
export const rendered = (el: Element): boolean => {
  const r = el.getBoundingClientRect();
  if (!(r.width > 0 && r.height > 0)) return false;
  const cv = (el as Element & { checkVisibility?: (o: object) => boolean }).checkVisibility;
  if (cv) return cv.call(el, { visibilityProperty: true, opacityProperty: true });
  const cs = getComputedStyle(el);
  return cs.visibility !== 'hidden' && cs.opacity !== '0';
};

/** Rendered and inside the viewport. */
export const visible = (el: Element): boolean => {
  const r = el.getBoundingClientRect();
  return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && rendered(el);
};

const enabled = (el: Element): boolean => !el.hasAttribute('disabled') && el.getAttribute('aria-disabled') !== 'true';
export const isDisabled = (el: Element): boolean => !enabled(el);

/** The visible Send button (the page keeps an invisible duplicate under aria-hidden). Returned even when disabled; null while busy (only Stop). */
export function sendButton(): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>('button[data-testid="code-prompt-send"]')) {
    if (!isOurs(el) && !el.closest('[aria-hidden="true"]')) return el;
  }
  return null;
}

/* ---------------------------------------------------------------- composer */

/** /code's composer, and the chat pages' (/new, /chat/…); the chat page's hidden decoy on /code is skipped as not visible. */
const COMPOSER = '[data-testid="code-prompt-input"], [data-testid="chat-input"]';
const lowest = (els: Iterable<HTMLElement>): HTMLElement | null => {
  let best: HTMLElement | null = null;
  let bottom = -Infinity;
  for (const el of els) {
    const b = el.getBoundingClientRect().bottom;
    if (b > bottom) { bottom = b; best = el; }
  }
  return best;
};

/** Generic fallback (pages other than /code, or a /code page whose markup moved): the lowest visible editable field. */
function genericComposer(): HTMLElement | null {
  const ok: HTMLElement[] = [];
  for (const el of document.querySelectorAll<HTMLElement>('textarea, [contenteditable="true"], [contenteditable=""], [role="textbox"]')) {
    if (isOurs(el) || !isEditable(el) && el.getAttribute('role') !== 'textbox') continue;
    if (el.closest('[data-approval-card-root], main[data-page]') || !visible(el)) continue;
    ok.push(el);
  }
  return lowest(ok);
}

/** The message composer. The hidden chat-page decoy and off-screen duplicates are ignored (they are not visible). */
export function composer(): HTMLElement | null {
  const vis: HTMLElement[] = [];
  for (const el of document.querySelectorAll<HTMLElement>(COMPOSER)) if (visible(el)) vis.push(el);
  return lowest(vis) || genericComposer();
}

export function composerEmpty(): boolean {
  const c = composer();
  if (!c) return true;
  const flag = c.getAttribute('data-doc-empty');
  if (flag !== null) return flag === 'true';
  const v = c instanceof HTMLTextAreaElement || c instanceof HTMLInputElement ? c.value : c.textContent || '';
  return v.trim() === '';
}

/** Focus the composer and put the caret at the end; false when there is none. */
export function focusComposer(): boolean {
  const el = composer();
  if (!el) return false;
  if (popupBesidesSidebar()) return false; // an official dialog / menu is open: never pull focus out from under it (a modal's focus trap would fight us)
  el.focus({ preventScroll: true });
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
    const n = el.value.length;
    el.setSelectionRange(n, n);
  } else {
    const sel = getSelection();
    if (sel) {
      const r = document.createRange();
      r.selectNodeContents(el);
      r.collapse(false);
      sel.removeAllRanges();
      sel.addRange(r);
    }
  }
  return document.activeElement === el;
}

/* ---------------------------------------------------------------- scroller */

const SCROLLER = '[data-transcript-list="shared"]';
const SIDEBAR = '#frame-peek-popover, [data-testid="sidebar"]';

const overflowScrolls = (el: Element): boolean => {
  const oy = getComputedStyle(el).overflowY;
  return oy === 'auto' || oy === 'scroll' || oy === 'overlay';
};

/** Visible area of a rect clipped to the viewport. */
const area = (r: DOMRect): number =>
  Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) * Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0));

export interface ScrollCand { el: HTMLElement; area: number }

/** Every element that actually scrolls vertically, largest visible area first (the sidebar list only when asked). */
export function scrollCandidates(withSidebar = true): ScrollCand[] {
  const out: ScrollCand[] = [];
  const root = document.scrollingElement as HTMLElement | null;
  if (root && root.scrollHeight > root.clientHeight + 8) out.push({ el: root, area: innerWidth * innerHeight });
  for (const el of document.body.querySelectorAll<HTMLElement>('*')) {
    if (el.scrollHeight <= el.clientHeight + 8 || el.clientHeight === 0) continue; // cheap check first
    if (!overflowScrolls(el) || isOurs(el)) continue;
    if (!withSidebar && el.closest(SIDEBAR)) continue;
    out.push({ el, area: area(el.getBoundingClientRect()) });
  }
  return out.sort((a, b) => b.area - a.area);
}

let cache: { el: HTMLElement; href: string } | null = null;

function genericScroller(): HTMLElement {
  const c = cache;
  if (c && c.href === location.href && c.el.isConnected && c.el.scrollHeight > c.el.clientHeight + 8) return c.el;
  const el = scrollCandidates(false)[0]?.el || (document.scrollingElement as HTMLElement) || document.documentElement;
  cache = { el, href: location.href };
  return el;
}

/** The transcript's scroll container. */
export function scroller(): HTMLElement {
  for (const el of document.querySelectorAll<HTMLElement>(SCROLLER)) if (visible(el)) return el;
  return genericScroller();
}

export const atBottom = (sc: HTMLElement): boolean => sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 4;

/* ---------------------------------------------------------------- run state, card */

const STOP = '[data-composer-stop] button[aria-label="Stop"]';
export function stopButton(): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(STOP)) if (visible(el)) return el;
  return null;
}
export function isBusy(): boolean {
  for (const el of document.querySelectorAll('[data-cds="ChatComposer"][data-busy="true"]')) if (rendered(el)) return true;
  return !!document.querySelector(STOP);
}

const CARD_ROOTS = '[data-question-card-slot] [data-approval-card-root], [data-inline-approval-slot] [data-approval-card-root]';
/** The "Suggested next actions" chip row is also marked as a card root; it is not a question / approval card. */
const isSuggestionRow = (el: Element): boolean =>
  !el.querySelector('button[data-cds-option], [data-cds="AskUserQuestion"]') &&
  (el.getAttribute('aria-label') === 'Suggested next actions' || !!el.querySelector('[data-testid="next-step-chip"]'));

/** The pending question / approval card: the outermost rendered card root of the last (bottom-most) one. It sits in
 *  `[data-question-card-slot]` (inside the transcript's assistant message) or `[data-inline-approval-slot]` (tail). */
export function card(): HTMLElement | null {
  const roots = Array.from(document.querySelectorAll<HTMLElement>(CARD_ROOTS)).filter((el) => rendered(el) && !isSuggestionRow(el));
  const top = roots.filter((el) => !roots.some((o) => o !== el && o.contains(el)));
  return top[top.length - 1] || null;
}

/** The card's choices in DOM order, the "something else" textarea (if any) last. */
export function cardItems(c: HTMLElement): HTMLElement[] {
  let items = Array.from(c.querySelectorAll<HTMLElement>('button[data-cds-option]')).filter(enabled);
  if (!items.length) {
    items = Array.from(c.querySelectorAll<HTMLElement>('button')).filter((b) => enabled(b) && rendered(b) && !b.closest('[aria-hidden="true"]'));
  }
  const ta = c.querySelector<HTMLElement>('textarea[aria-label="Something else"]') ||
    Array.from(c.querySelectorAll<HTMLElement>('textarea')).find(rendered) || null;
  if (ta && rendered(ta)) items.push(ta);
  return items;
}
export const isPressed = (el: Element): boolean => el.getAttribute('aria-pressed') === 'true';

/* ---------------------------------------------------------------- sidebar, sessions */

export const sidebar = (): HTMLElement | null => document.querySelector<HTMLElement>(SIDEBAR);
export const sidebarOpen = (): boolean => sidebar()?.getAttribute('data-side-sheet') === 'open';
export const sidebarClose = (): HTMLElement | null => document.querySelector<HTMLElement>('button[data-phone-sheet-close]');
export const newSessionLink = (): HTMLElement | null => document.querySelector<HTMLElement>('a[data-new-row="page"][href="/code"]');

export type Status = 'waiting' | 'running' | 'unread' | 'error' | '';
export interface SessionLink { path: string; title: string; status: Status; current: boolean }

const SESSION_PATH = /^\/code\/session_[A-Za-z0-9_-]+$/;
const STATUS_BY_LABEL: Record<string, Status> = { 'Awaiting input': 'waiting', Running: 'running', 'Unread response': 'unread', 'Something went wrong': 'error' };

export function currentSessionPath(): string | null {
  return SESSION_PATH.test(location.pathname) ? location.pathname : null;
}

const cleanTitle = (s: string | null | undefined): string => (s || '').replace(/\s+/g, ' ').trim();

function rowStatus(row: Element | null): Status {
  if (!row) return '';
  const img = row.querySelector('span[role="img"][aria-label]');
  const byLabel = img ? STATUS_BY_LABEL[img.getAttribute('aria-label') || ''] : undefined;
  if (byLabel) return byLabel;
  if (row.querySelector('[data-attention="waiting"]')) return 'waiting';
  if (row.querySelector('[data-attention="unread"]')) return 'unread';
  return '';
}

const hrefPath = (a: Element): string => (a.getAttribute('href') || '').replace(/[?#].*$/, '');

function linkOf(a: HTMLAnchorElement, path: string): SessionLink {
  const row = a.closest('li[data-row]') || a.closest('[data-row-key]');
  const title = cleanTitle(a.querySelector('span[data-plain-title]')?.textContent) ||
    cleanTitle(a.querySelector('[data-row-label]')?.textContent) || cleanTitle(a.textContent) || path;
  return { path, title, status: rowStatus(row), current: a.getAttribute('aria-current') === 'page' };
}

function collect(anchors: Iterable<HTMLAnchorElement>): SessionLink[] {
  const out = new Map<string, SessionLink>();
  for (const a of anchors) {
    const path = hrefPath(a);
    if (!SESSION_PATH.test(path)) continue;
    const l = linkOf(a, path);
    const prev = out.get(path);
    if (prev) { prev.current ||= l.current; if (!prev.status) prev.status = l.status; continue; }
    out.set(path, l);
  }
  return Array.from(out.values());
}

const SESSION_ANCHOR = 'a[data-row-main-button][href^="/code/session_"]';

/** Sidebar session anchors (they exist while the sidebar is shut), de-duplicated by path, in sidebar order. */
export function sessionLinks(): SessionLink[] {
  return collect(document.querySelectorAll<HTMLAnchorElement>(SESSION_ANCHOR));
}

/** Waiting sessions listed on the /code start card. */
export function waitingFromHome(): SessionLink[] {
  const out: SessionLink[] = [];
  for (const li of document.querySelectorAll('li[data-row-key^="waiting-session:"]')) {
    const id = /session_[A-Za-z0-9_-]+/.exec(li.getAttribute('data-row-key') || '')?.[0];
    if (!id) continue;
    const title = cleanTitle(li.querySelector('span[data-plain-title]')?.textContent) || cleanTitle(li.textContent).slice(0, 60) || id;
    out.push({ path: '/code/' + id, title, status: 'waiting', current: false });
  }
  return out;
}

/** The sidebar anchor of a session, if rendered. */
export function sessionAnchor(path: string): HTMLElement | null {
  for (const a of document.querySelectorAll<HTMLElement>(SESSION_ANCHOR)) {
    if (hrefPath(a) === path) return a;
  }
  return null;
}

/* ---------------------------------------------------------------- official pins (the sidebar's Pinned section) */

const PINNED = '[data-testid="sidebar-pinned"]';
const FAMILY = '[data-pinned-family]';
export const pinnedSection = (): HTMLElement | null => document.querySelector<HTMLElement>(PINNED);

/** Anchors of the Pinned section in display order; the nested children of a pinned session are not pins of their own. */
const pinnedAnchors = (): HTMLAnchorElement[] =>
  Array.from(document.querySelectorAll<HTMLAnchorElement>(`${PINNED} ${SESSION_ANCHOR}`)).filter((a) => !a.closest(FAMILY));

/** The official pins in display order. */
export const pinnedLinks = (): SessionLink[] => collect(pinnedAnchors());

/** For a session nested under a pinned one: the pinned head's path; else null. */
export function pinnedHeadOf(path: string): string | null {
  for (const a of document.querySelectorAll<HTMLElement>(SESSION_ANCHOR)) {
    if (hrefPath(a) !== path) continue;
    const fam = a.closest(FAMILY);
    const id = /session_[A-Za-z0-9_-]+/.exec(fam?.getAttribute('data-shifts-with') || '')?.[0] ||
      a.closest('[data-family-head]')?.getAttribute('data-family-head');
    if (id) return '/code/' + id.replace(/^.*(session_[A-Za-z0-9_-]+)$/, '$1');
  }
  return null;
}

export const isPinnedOfficial = (path: string): boolean => pinnedLinks().some((l) => l.path === path);

/** The Pinned section's collapse button (only when it is collapsed AND shows no sessions is it worth pressing). */
export function pinnedToggleIfCollapsed(): HTMLElement | null {
  const sec = pinnedSection();
  if (!sec) return null;
  const b = sec.querySelector<HTMLElement>('button[data-group-toggle]');
  if (!b || b.getAttribute('aria-expanded') !== 'false') return null;
  return sec.querySelector(SESSION_ANCHOR) ? null : b;
}

/** The "More options for ..." button of a session's row: the Pinned row first when preferPinned, else the first row. */
export function rowMenuButton(path: string, preferPinned: boolean): HTMLElement | null {
  const btns: { b: HTMLElement; pinned: boolean }[] = [];
  for (const a of document.querySelectorAll<HTMLElement>(SESSION_ANCHOR)) {
    if (hrefPath(a) !== path) continue;
    const row = a.closest('[data-row-key]') || a.closest('li[data-row]');
    const b = row?.querySelector<HTMLElement>('[data-row-controls] button[aria-label^="More options for "]');
    if (b) btns.push({ b, pinned: !!a.closest(PINNED) && !a.closest(FAMILY) });
  }
  return (btns.find((x) => x.pinned === preferPinned) || btns[0])?.b || null;
}

/** The menu a trigger has open (aria-expanded + aria-controls), visible or not (floating-ui may hide it while the sidebar is shut). */
export function menuOf(trigger: Element): HTMLElement | null {
  if (!trigger.isConnected || trigger.getAttribute('aria-expanded') !== 'true') return null;
  const id = trigger.getAttribute('aria-controls');
  const el = id ? document.getElementById(id) : null;
  if (!el || el.closest('[data-closed], [data-ending-style]')) return null;
  return el.getAttribute('role') === 'menu' ? el : el.querySelector<HTMLElement>('[role="menu"]');
}

/** The open (not closing) menu, if any; it may sit offscreen while the sidebar is shut. */
export function openMenu(): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>('[role="menu"]')) {
    if (isOurs(el) || el.closest('[data-closed], [data-ending-style], [aria-hidden="true"], main[data-page]')) continue;
    if (rendered(el)) return el;
  }
  return null;
}

const UNPIN = /^\s*(un-?pin|remove from pinned)\b|ピン(留め)?を?(外|解除)/i;
const PIN = /^\s*pin\b|ピン留め(する)?$/i;
export const menuItems = (menu: Element): HTMLElement[] => Array.from(menu.querySelectorAll<HTMLElement>('[role^="menuitem"]'));
const itemLabel = (el: Element): string => cleanTitle(el.textContent);

/** The menu's Pin / Unpin item (matched on the item's text or aria-label), or null. */
export function pinMenuItem(menu: Element, which: 'pin' | 'unpin'): HTMLElement | null {
  const re = which === 'pin' ? PIN : UNPIN;
  return menuItems(menu).find((el) => re.test(itemLabel(el)) || re.test(el.getAttribute('aria-label') || '')) || null;
}

export function sessionTitle(): string {
  const h = document.querySelector('[data-perf-region="header"] h2[aria-label]')?.getAttribute('aria-label');
  if (h) return cleanTitle(h);
  const cur = sessionLinks().find((l) => l.current);
  return cur ? cur.title : cleanTitle(document.title);
}

/* ---------------------------------------------------------------- transcript rows */

const ROW = '[data-testid="transcript-row"]';
export const rows = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>(ROW)).filter(visible);
/** Every rendered row (rows near the viewport; the list is virtualised). */
export const allRows = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>(ROW)).filter(rendered);
export const isUserRow = (row: Element): boolean => row.matches('[data-perf-row="human"]') || !!row.querySelector('[data-perf-row="human"]');
export const userRows = (): HTMLElement[] => rows().filter(isUserRow);
export const rewindButton = (row: Element): HTMLButtonElement | null => row.querySelector<HTMLButtonElement>('button[aria-label^="Rewind"]');
export function copyButton(row: Element): HTMLElement | null {
  for (const sel of ['[data-testid="user-message-copy"]', 'button[aria-label="Copy"]', 'button[aria-label^="Copy"]']) {
    const b = row.querySelector<HTMLElement>(sel);
    if (b) return b;
  }
  if (row.matches('[data-last-message="true"]') || row.querySelector('[data-last-message="true"]')) {
    return document.querySelector<HTMLElement>('[data-testid="transcript-tail-actions"] button[aria-label^="Copy"]');
  }
  return null;
}
export function rowText(row: Element): string {
  const m = row.querySelector('[data-testid="user-message"], [data-testid="assistant-message"]');
  return (m || row).textContent?.trim() || '';
}
export const rowToggles = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('button[data-cds-row-toggle]')).filter(visible);

/* ---------------------------------------------------------------- popups */

const POPUP = '[data-cds-overlay], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

/**
 * The official popup / menu / dialog that is open right now, or null. The open sidebar counts too (returned only
 * when nothing else is open). Closing Base UI popups linger in the DOM with data-closed: they do not count.
 */
export function pagePopup(): Element | null {
  const sb = sidebar();
  let side: Element | null = null;
  for (const el of document.querySelectorAll(POPUP)) {
    if (isOurs(el)) continue;
    if (el === sb) { if (sidebarOpen()) side = el; continue; }
    if (el.closest('[data-closed], [data-ending-style], [aria-hidden="true"], main[data-page]')) continue;
    if (!visible(el)) continue;
    if (el.getAttribute('role') === 'listbox' && !el.closest('[data-cds-overlay]')) {
      if (!el.id) continue;
      const id = CSS.escape(el.id);
      if (!document.querySelector(`[aria-controls="${id}"][aria-expanded="true"], [aria-owns="${id}"][aria-expanded="true"]`)) continue;
    }
    return el;
  }
  return side;
}
export const isSidebar = (el: Element | null): boolean => !!el && el === sidebar();

/** An official full-screen dialog (e.g. the "quiet hours" screen) hides the normal page parts on purpose. */
export const FULLSCREEN_DIALOG = '[data-cds="Dialog"][data-cds-tall-window]';
const BUTTONS = 'button, a[href], [role="button"]';

/** The popup is a dialog with buttons (not a menu / listbox / the sidebar): our button cursor drives it. */
export function isButtonDialog(pop: Element | null): boolean {
  if (!pop || isSidebar(pop)) return false;
  const role = pop.getAttribute('role');
  if (role === 'menu' || role === 'listbox') return false;
  return pop.matches(FULLSCREEN_DIALOG) || role === 'dialog' || role === 'alertdialog';
}
/** Visible, enabled clickable elements of a dialog, in document order. */
export function dialogButtons(pop: Element): HTMLElement[] {
  return Array.from(pop.querySelectorAll<HTMLElement>(BUTTONS))
    .filter((el) => !isOurs(el) && !isDisabled(el) && rendered(el));
}
/** Index of the primary button: the one whose text says "open", else the first. */
export function primaryIndex(items: HTMLElement[]): number {
  const k = items.findIndex((el) => /open/i.test(el.textContent || ''));
  return k >= 0 ? k : 0;
}
export const buttonLabel = (el: Element): string => (el.textContent || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40);

/* ---------------------------------------------------------------- self-check */

/** Parts of the page this script depends on that are missing (empty = all found). Only on /code pages. */
/** "" when none is open, else a note naming it (its h1 title). */
export function fullscreenNote(): string {
  for (const d of document.querySelectorAll<HTMLElement>(FULLSCREEN_DIALOG)) {
    if (isOurs(d) || d.closest('[data-closed], [data-ending-style], [aria-hidden="true"]')) continue;
    const t = (d.querySelector('h1')?.textContent || d.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    return `公式の全画面表示中（${t || '見出しなし'}）`;
  }
  return '';
}

/** Missing page parts. Empty while an official full-screen dialog is open (see fullscreenNote). */
export function selfCheck(): string[] {
  if (fullscreenNote()) return [];
  const missing: string[] = [];
  const need = (name: string, ok: unknown) => { if (!ok) missing.push(name); };
  if (currentSessionPath()) {
    need('composer', Array.from(document.querySelectorAll<HTMLElement>(COMPOSER)).some(visible));
    need('scroller', Array.from(document.querySelectorAll<HTMLElement>(SCROLLER)).some(visible));
    need('sidebar', sidebar());
    need('sidebar trigger', document.querySelector('button[data-testid="sidebar-compact-trigger"]'));
    need('session links', document.querySelector('a[data-row-main-button][href^="/code/session_"]'));
  } else if (/^\/code\/?$/.test(location.pathname)) {
    need('composer', Array.from(document.querySelectorAll<HTMLElement>(COMPOSER)).some(visible));
    need('sidebar', sidebar());
    need('new session link', newSessionLink());
  }
  return missing;
}

// ---- touch layer ----
// sidebar(), sidebarOpen(), sidebarClose() and pagePopup() are defined above.
export const sidebarTrigger = (): HTMLElement | null => document.querySelector<HTMLElement>('button[data-testid="sidebar-compact-trigger"]');
/** The official usage gauge (sidebar footer); its aria-label carries every percentage. */
export const usageButton = (): HTMLElement | null => {
  for (const el of document.querySelectorAll<HTMLElement>('button[aria-label^="Usage:"]')) if (!isOurs(el)) return el;
  return null;
};
export const HEADER = '[data-perf-region="header"]';
export const header = (): HTMLElement | null => document.querySelector<HTMLElement>(HEADER);

/** Small icon buttons that get a bigger (invisible) hit area. */
export const TAP_TARGETS: readonly string[] = [
  'button[data-testid="sidebar-compact-trigger"]',
  'button[data-phone-sheet-close]',
  `${HEADER} [role="toolbar"] button[data-cds-icon-only]`,
  'button[data-testid="code-prompt-send"]',
  '[data-composer-stop] button',
  'button[aria-label="Add"][aria-haspopup="menu"]',
  'button[data-testid="jump-to-latest"]',
];

/** Session rows in the sidebar list (the fixed nav rows are not session rows). */
export const SESSION_ROW = 'li[data-row]:has(a[href^="/code/session_"])';

/** Elements whose computed look the dump reports (so the next styling round is not blind). */
export const STYLE_PROBES: readonly { name: string; sel: string }[] = [
  { name: 'prose', sel: '[data-cds="Prose"]' },
  { name: 'user message', sel: '[data-testid="user-message"]' },
  { name: 'composer', sel: '[data-testid="code-prompt-input"]' },
  { name: 'header', sel: HEADER },
  { name: 'header title', sel: `${HEADER} h2` },
  { name: 'sidebar row', sel: '#frame-peek-popover li[data-row]' },
  { name: 'sidebar row link', sel: '#frame-peek-popover a[data-row-main-button]' },
  { name: 'html', sel: 'html' },
  { name: 'body', sel: 'body' },
];

/** Nearest ancestor (starting at el) that scrolls horizontally right now (code blocks, tables), or null. */
export function hScrollable(el: Element | null): HTMLElement | null {
  for (let e = el; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
    if (e.scrollWidth <= e.clientWidth + 2) continue; // cheap check first
    const ox = getComputedStyle(e).overflowX;
    if (ox === 'auto' || ox === 'scroll' || ox === 'overlay') return e as HTMLElement;
  }
  return null;
}

/** Like pagePopup(), but the sidebar sheet itself (a role=dialog) does not count: swipes work inside it. */
/** Like pagePopup(), but the open sidebar sheet itself does not count: swipes work inside it. */
export function popupBesidesSidebar(): Element | null {
  const p = pagePopup();
  return p && !isSidebar(p) ? p : null;
}
