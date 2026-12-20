/*
 * kbd-claude userscript: Vim-style keys on the official claude.ai/code page (docs/USERSCRIPT.md).
 * Modes are derived from the DOM (mode.ts). Keys come from the one table in keymap.ts. Esc, Ctrl+[ and Cmd+.
 * all go through handleEsc. This file wires events; the page selectors are all in dom.ts.
 */
import { isEsc } from './esc';
import { ACTIONS, VERSION, sendEnter } from './actions';
import { observeStatuses } from './activity';
import { askAway, backToCard, cardChoice, enterAsk, inCardEditable, syncCard } from './ask';
import { guardUniversalLinks, killAppBanner } from './banner';
import { choiceAct } from './choice';
import { dialogChoice, fullscreenEsc, syncDialog, startDialogLog } from './dialog';
import type { ChoiceAct, ChoiceCfg } from './choice';
import { card, composer, composerEmpty, isEditable, sessionLinks, isOurs, isSidebar, pagePopup, fullscreenNote, selfCheck, sessionTitle, sidebarClose, stopButton, isBusy } from './dom';
import { moveCaret, sendArrow } from './caret';
import type { Dir } from './caret';
import { CTRL_NAV, lookup, keyName } from './keymap';
import type { Act } from './keymap';
import { filterFocused, filterEmpty, filterInput, leaveFilter, listChoice, openFilter, refreshOpenList, togglePinSelected } from './lists';
import { mode, refreshChip, selfState } from './mode';
import { settleMode, trackVisit } from './nav';
import { logStart, notifyPath, paneInactive, role, startPane, startShell, startSplitWatch } from './split';
import { startTouch } from './touch';
import { usageChanged } from './skin';
import { startUsage } from './usage';
import { closeSheet, injectStyle, sheetCopy, sheetOpen, sheetScroller, toast } from './ui';

const stop = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation(); };
const PREFIX_MS = 1000;
const STOP_ARM_MS = 1500;

/* ---- pending prefix keys / count (cleared after 1 s) ---- */
let pendKeys: string[] = [];
let pendCount = '';
let pendTimer = 0;
const pendingAny = (): boolean => pendKeys.length > 0 || pendCount !== '';
function clearPending(): void { pendKeys = []; pendCount = ''; clearTimeout(pendTimer); }
function armPending(): void { clearTimeout(pendTimer); pendTimer = window.setTimeout(clearPending, PREFIX_MS); }

let stopArmedUntil = 0;

const blurActive = () => { (document.activeElement as HTMLElement | null)?.blur?.(); };

/** Ctrl+[ and Cmd+. become a real Escape for the page (keydown + keyup). Our own listener ignores untrusted events. */
function sendEscape(target: Element | null): void {
  const t = target || document.body;
  for (const type of ['keydown', 'keyup']) {
    t.dispatchEvent(new KeyboardEvent(type, { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true, composed: true }));
  }
}

/** Close whatever popup is open: the open sidebar through its close button, anything else through the page's own Escape. */
function closePopup(e: KeyboardEvent, pop: Element, real: boolean): void {
  if (fullscreenEsc(pop)) { stop(e); return; } // an official full-screen notice: no Escape closes it, show the hint
  if (isSidebar(pop)) { stop(e); sidebarClose()?.click(); return; }
  if (real) return; // let the page's Escape through
  stop(e);
  sendEscape(document.activeElement && document.activeElement !== document.body ? document.activeElement : null);
}

/** The single Esc path (docs/USERSCRIPT.md section 5). */
function handleEsc(e: KeyboardEvent): void {
  const real = !e.ctrlKey && !e.metaKey; // a real Escape (isEsc already matched); Ctrl+[ / Cmd+. are the translated ones
  const active = document.activeElement;

  // 1. our sheet (help, dump, list)
  if (sheetOpen()) {
    stop(e);
    const l = listChoice();
    if (l) choiceAct(l, 'esc'); else closeSheet();
    return;
  }
  // 2. focus in an editable
  if (isEditable(active)) {
    const pop = pagePopup();
    if (pop) { closePopup(e, pop, real); return; }
    stop(e);
    if (inCardEditable()) { backToCard(); return; }
    blurActive();
    askAway.clear();
    if (card()) enterAsk();
    return;
  }
  // 3. a page popup
  const pop = pagePopup();
  if (pop) { closePopup(e, pop, real); return; }
  stop(e);
  // 4. ASK: step out of the card, never stop the run
  if (mode() === 'ASK') { const c = cardChoice(); if (c) choiceAct(c, 'esc'); return; }
  // 5. NOR
  if (pendingAny()) { clearPending(); return; }
  if (isBusy() && !card()) {
    const now = Date.now();
    if (now < stopArmedUntil) {
      stopArmedUntil = 0;
      const b = stopButton();
      if (b) { b.click(); toast('停止'); } else toast('停止ボタンが見つかりません');
    } else {
      stopArmedUntil = now + STOP_ARM_MS;
      toast('もう一度 Esc で停止', STOP_ARM_MS);
    }
  }
}

function activeChoice(): ChoiceCfg | null {
  const l = listChoice();
  if (l) return l;
  const m = mode();
  return m === 'ASK' ? cardChoice() : m === 'POP' ? dialogChoice() : null;
}

function runChoice(act: Act, name: string): void {
  if (act === 'l.pin') { void togglePinSelected(); return; }
  if (act === 'l.close') { closeSheet(); return; }
  if (act === 'l.filter') { openFilter(); return; }
  const c = activeChoice();
  if (!c) return;
  const map: Record<string, ChoiceAct> = { 'c.next': 'next', 'c.prev': 'prev', 'c.pick': 'pick', 'c.first': 'first', 'c.last': 'last', 'c.digit': 'digit' };
  choiceAct(c, map[act], /^[1-9]$/.test(name) ? Number(name) : 0);
}

/** TXT mode: scroll / copy / close the open text sheet (help, dump). Its one scrolling element does the moving. */
function runText(act: Act): void {
  if (act === 't.close') { closeSheet(); return; }
  if (act === 't.copy') { sheetCopy(); return; }
  const el = sheetScroller();
  if (!el) return;
  const line = (parseFloat(getComputedStyle(el).lineHeight) || 16) * 3;
  const H = el.clientHeight;
  const max = el.scrollHeight - H;
  const to = (v: number) => { el.scrollTop = Math.max(0, Math.min(max, v)); };
  const by = (d: number) => to(el.scrollTop + d);
  switch (act) {
    case 't.down': by(line); break;
    case 't.up': by(-line); break;
    case 't.halfDown': by(H / 2); break;
    case 't.halfUp': by(-H / 2); break;
    case 't.pageDown': by(H - line / 3); break;
    case 't.pageUp': by(-(H - line / 3)); break;
    case 't.top': to(0); break;
    case 't.bottom': to(max); break;
    case 't.left': el.scrollLeft = Math.max(0, el.scrollLeft - el.clientWidth / 3); break;
    case 't.right': el.scrollLeft += el.clientWidth / 3; break;
  }
}

/** A finger on our own overlay must scroll it: keep the page's own (possibly preventDefault-ing) touch listeners from seeing it. Passive, never preventDefault. */
function guardOverlayTouch(): void {
  const h = (e: Event): void => { const t = e.target; if (t instanceof Element && isOurs(t)) e.stopImmediatePropagation(); };
  for (const type of ['touchstart', 'touchmove']) window.addEventListener(type, h, { capture: true, passive: true });
}

/** Keys while our list's filter field has focus: ours (the page never sees them); letters stay native typing. */
const FILTER_NAV: Record<string, ChoiceAct> = { ArrowDown: 'next', 'C-j': 'next', 'C-n': 'next', ArrowUp: 'prev', 'C-k': 'prev', 'C-p': 'prev', Enter: 'pick' };
function filterKey(e: KeyboardEvent): void {
  e.stopImmediatePropagation(); // no preventDefault: the typing itself is the browser's
  const name = keyName(e);
  if (!name || (e.ctrlKey && e.shiftKey)) return;
  const l = listChoice();
  const nav = FILTER_NAV[name];
  if (nav && l) { e.preventDefault(); choiceAct(l, nav); return; }
  if (name === 'Backspace' && filterEmpty()) { e.preventDefault(); leaveFilter(); return; }
  const input = filterInput();
  if ((name === 'C-h' || name === 'C-l') && input) { e.preventDefault(); moveCaret(input, name === 'C-h' ? 'h' : 'l'); }
}

function onKey(e: KeyboardEvent): void {
  if (!e.isTrusted) return; // our own synthetic Escape
  if (e.isComposing || e.keyCode === 229) { if (filterFocused()) e.stopImmediatePropagation(); return; } // the IME is composing
  setTimeout(refreshChip, 40); // after the page (or the browser) has reacted to a key we let through
  if (isEsc(e)) { handleEsc(e); refreshChip(); return; }
  if (filterFocused()) { filterKey(e); refreshChip(); return; }
  const name = keyName(e);
  if (!name) return;
  const m = mode();
  // Ctrl+h/j/k/l = arrows: in a page popup (also the composer's / menu) a synthetic arrow, in an editable the caret; elsewhere the lookup aliases them to h/j/k/l
  const seqNext = pendKeys.length > 0; // after a prefix (C-w) the key belongs to the sequence (C-w C-h), never the arrow alias
  if (CTRL_NAV[name] && !seqNext && e.shiftKey) return; // Ctrl+Shift+letter is not ours
  if (CTRL_NAV[name] && !seqNext && m !== 'LST' && m !== 'TXT') {
    const d = CTRL_NAV[name] as Dir;
    const pop = m === 'POP' || m === 'INS' ? pagePopup() : null;
    const dlg = m === 'POP' && (name === 'C-j' || name === 'C-k') ? dialogChoice() : null; // a button dialog: C-j / C-k move its cursor
    if (dlg) { stop(e); choiceAct(dlg, name === 'C-j' ? 'next' : 'prev'); refreshChip(); return; }
    if (pop) { stop(e); sendArrow(document.activeElement && document.activeElement !== document.body ? document.activeElement : pop, d); return; }
    if (m === 'INS' && document.activeElement) { stop(e); moveCaret(document.activeElement, d); return; }
  }
  const insEmpty = m === 'INS' && document.activeElement === composer() && composerEmpty();

  // count digits (NOR only)
  if (m === 'NOR' && pendKeys.length === 0 && /^[0-9]$/.test(name) && (pendCount !== '' || name !== '0')) {
    stop(e);
    pendCount += name;
    armPending();
    return;
  }
  let r = lookup(m, [...pendKeys, name], insEmpty);
  if (!r && pendKeys.length) { pendKeys = []; r = lookup(m, [name], insEmpty); } // a broken sequence: treat the key afresh
  if (r && r !== 'prefix' && m === 'POP' && r.bind.act.startsWith('c.') && !dialogChoice()) r = null; // menus / listboxes: these keys belong to the page
  if (!r) { if (pendKeys.length === 0) pendCount = ''; return; }
  if (r !== 'prefix' && r.bind.act === 'send') { clearPending(); sendEnter(e); return; } // consumes Enter only when it really sends
  stop(e);
  if (r === 'prefix') { pendKeys = [...pendKeys, name]; armPending(); return; }
  const count = pendCount ? Math.min(Number(pendCount), 999) : 1;
  const hasCount = pendCount !== '';
  clearPending();
  const act = r.bind.act;
  if (act.startsWith('t.')) runText(act);
  else if (act.startsWith('c.') || act.startsWith('l.')) runChoice(act, name);
  else ACTIONS[act]?.({ count, hasCount });
  refreshChip();
}

/* ---- observer: one, coalesced ---- */
let lastPath = '';
let lastTitle = '';
let tick = 0;
function onChange(): void {
  tick = 0;
  if (location.pathname !== lastPath) {
    lastPath = location.pathname;
    notifyPath();
    selfState.missing = [];
    selfState.note = '';
    setTimeout(() => { selfState.missing = selfCheck(); selfState.note = fullscreenNote(); refreshChip(); }, 3000);
  }
  observeStatuses(sessionLinks()); // before trackVisit: a visit is always newer than the statuses seen in the same tick
  const title = location.pathname + '|' + document.title + '|' + sessionTitle();
  if (title !== lastTitle) { lastTitle = title; trackVisit(); }
  refreshOpenList();
  syncCard();
  syncDialog();
  refreshChip();
}
const schedule = () => { if (!tick) tick = window.setTimeout(onChange, 120); };

/** Default mode on load: the composer (INS), or the pending card (ASK). iOS may refuse the focus; that is fine. */
async function settleOnLoad(): Promise<void> {
  if (!location.pathname.startsWith('/code')) return;
  const end = Date.now() + 5000;
  while (Date.now() < end) {
    const a = document.activeElement;
    if (paneInactive()) return; // the other pane has the keyboard
    if (mode() !== 'NOR' || (a && a !== document.body)) return; // the user (or a card) already took the focus
    if (composer() || card()) { settleMode(); refreshChip(); return; }
    await new Promise((r) => setTimeout(r, 100));
  }
}

function start(): void {
  injectStyle();
  document.addEventListener('focusin', refreshChip, true);
  document.addEventListener('focusout', () => setTimeout(refreshChip, 0), true);
  new MutationObserver((recs) => {
    if (recs.every((r) => (r.target as Element).closest?.('[data-kbd]'))) return; // our chip / toasts / sheets
    schedule();
  }).observe(document.body, { childList: true, subtree: true, attributes: true,
    attributeFilter: ['data-side-sheet', 'data-busy', 'data-doc-empty', 'aria-hidden', 'data-closed', 'data-open', 'hidden', 'open', 'disabled'] });
  addEventListener('popstate', schedule);
  onChange();
  refreshChip();
  toast(`kbd-claude ${VERSION}: K でキー一覧`, 1600);
  startTouch();
  startDialogLog();
  startUsage(() => { refreshChip(); usageChanged(); });
  void settleOnLoad();
  startSplitWatch();
}

// Runs at document-start: the key listener must come before the page's own, and the app banners must go before Safari looks.
if (!(window as unknown as { __kbdClaude?: boolean }).__kbdClaude) {
  (window as unknown as { __kbdClaude?: boolean }).__kbdClaude = true;
  logStart();
  if (role === 'shell') {
    startShell(); // the two-pane frame: no official app, no keys (they go to the panes)
  } else {
    window.addEventListener('keydown', onKey, true);
    guardOverlayTouch();
    guardUniversalLinks();
    killAppBanner(role !== 'pane'); // a pane never reloads itself for the banner
    if (role === 'pane') startPane();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
  }
}
