/* What each key-table action does. Bound to keys only in keymap.ts. */
import { stamp } from './activity';
import { askAway, enterAsk } from './ask';
import {
  allRows, atBottom, card, copyButton, currentSessionPath, composer, focusComposer, isDisabled, pagePopup, sendButton, rewindButton, rowText,
  rowToggles, scroller, userRows, rows,
} from './dom';
import { dump } from './dump';
import type { Act } from './keymap';
import { helpItems, helpText } from './keymap';
import { openList, allItems, waitingItems } from './lists';
import { selfState, refreshChip } from './mode';
import { lastVisited, newSession, openSession, pinOpen, pinStep, unpinAndNext } from './nav';
import { isPinned, readyPins, setPinned } from './pins';
import { showUsageSheet } from './skin';
import { splitNow, splitOnly, splitPane } from './split';
import { copy, sheet, toast } from './ui';

declare const __VERSION__: string;
export const VERSION = typeof __VERSION__ === 'string' ? __VERSION__ : 'dev';
const LINE = 56;

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/** G: the transcript is virtualised, so keep going over a few frames until the end is really reached. */
let scrollGen = 0; // any other scroll key cancels a running G
async function goBottom(): Promise<void> {
  const gen = ++scrollGen;
  const sc = scroller();
  let stable = 0;
  for (let i = 0; i < 12 && stable < 2 && gen === scrollGen; i++) {
    const h = sc.scrollHeight;
    sc.scrollTop = h;
    await frame();
    if (gen !== scrollGen) return;
    stable = sc.scrollHeight === h && atBottom(sc) ? stable + 1 : 0;
  }
  if (card()) { askAway.clear(); enterAsk(); }
  refreshChip();
}

const mid = (sc: HTMLElement) => { const r = sc.getBoundingClientRect(); return r.top + r.height / 2; };
const dist = (el: Element, y: number): number => {
  const r = el.getBoundingClientRect();
  return y >= r.top && y <= r.bottom ? 0 : Math.min(Math.abs(r.top - y), Math.abs(r.bottom - y));
};
const nearest = <T extends Element>(els: T[], y: number): T | null =>
  els.reduce<T | null>((best, el) => (!best || dist(el, y) < dist(best, y) ? el : best), null);

function alignRow(dir: 1 | -1): void {
  const sc = scroller();
  const top = sc.getBoundingClientRect().top;
  const rs = allRows().map((r) => ({ r, d: r.getBoundingClientRect().top - top }));
  const t = dir > 0 ? rs.find((x) => x.d > 4) : [...rs].reverse().find((x) => x.d < -4);
  if (t) sc.scrollTop += t.d;
  else sc.scrollTop += dir * sc.clientHeight * 0.9; // no rendered row there (virtualised): a page instead
}

function rewind(): void {
  const sc = scroller();
  const y = mid(sc);
  const us = userRows();
  let pick: HTMLElement | undefined;
  for (const u of us) if (u.getBoundingClientRect().top <= y) pick = u;
  pick ||= us[0];
  const b = pick && rewindButton(pick);
  if (!b) { toast('巻き戻しボタンが見つかりません'); return; }
  if (isDisabled(b)) { toast('実行中は巻き戻せません'); return; }
  b.click();
}

function yank(): void {
  const row = nearest(rows(), mid(scroller()));
  if (!row) { toast('コピーできるメッセージがありません'); return; }
  const b = copyButton(row);
  if (b && !isDisabled(b)) { b.click(); toast('コピー'); return; }
  void copy(rowText(row)).then((ok) => toast(ok ? 'コピー' : 'コピーできません'));
}

function needInput(): void {
  const items = waitingItems();
  if (!items.length) { toast('入力待ちなし'); return; }
  if (items.length === 1) { openSession(items[0].path); return; }
  openList('r', items);
}

function dumpNow(): void {
  const text = dump(VERSION);
  sheet('ダンプ', text, { copyNow: true });
}

async function pinToggle(): Promise<void> {
  const p = currentSessionPath();
  if (!p) { toast('セッションを開いてから p'); return; }
  await readyPins();
  const want = !isPinned(p);
  if (await setPinned(p, want)) toast(want ? 'ピン留め' : 'ピン解除');
}

/* ---- Enter sends (the official page may treat Enter as a newline on touch devices) ---- */
const COMPOSE_GRACE_MS = 80;
let composeEnd = -Infinity;
document.addEventListener('compositionend', () => { composeEnd = Date.now(); }, true);

/** Enter in the composer. Returns true when it was consumed (sent or deliberately swallowed); false = leave it to the page. */
export function sendEnter(e: KeyboardEvent): boolean {
  if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return false;
  const c = composer();
  if (!c || document.activeElement !== c) return false;
  if (pagePopup()) return false;
  if (Date.now() - composeEnd < COMPOSE_GRACE_MS) return false;
  const b = sendButton();
  if (!b) return false;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (!isDisabled(b)) { b.click(); stamp(currentSessionPath()); }
  return true;
}

export interface Ctx { count: number; hasCount: boolean }

const SCROLLY: Act[] = ['down', 'up', 'halfDown', 'halfUp', 'pageDown', 'pageUp', 'top', 'rowPrev', 'rowNext'];
const RAW: Partial<Record<Act, (c: Ctx) => void>> = {
  down: ({ count }) => {
    const sc = scroller();
    if (atBottom(sc) && card()) { askAway.clear(); enterAsk(); return; }
    sc.scrollTop += LINE * count;
  },
  up: ({ count }) => { scroller().scrollTop -= LINE * count; },
  halfDown: () => { const s = scroller(); s.scrollTop += s.clientHeight / 2; },
  halfUp: () => { const s = scroller(); s.scrollTop -= s.clientHeight / 2; },
  pageDown: () => { const s = scroller(); s.scrollTop += s.clientHeight * 0.9; },
  pageUp: () => { const s = scroller(); s.scrollTop -= s.clientHeight * 0.9; },
  top: ({ count, hasCount }) => { if (hasCount) void pinOpen(count); else scroller().scrollTop = 0; },
  bottom: () => { void goBottom(); },
  rowPrev: () => alignRow(-1),
  rowNext: () => alignRow(1),
  focusComposer: () => { if (!focusComposer()) toast('入力欄が見つかりません'); },
  newSession,
  pinToggle: () => { void pinToggle(); },
  pinUnpinNext: () => { void unpinAndNext(); },
  pinPrev: () => { void pinStep(-1); },
  pinNext: () => { void pinStep(1); },
  lastVisited,
  paneOther: () => { if (!splitPane('other', true)) void pinStep(1); },
  paneLeft: () => splitPane('left'),
  paneRight: () => splitPane('right'),
  splitOnly,
  splitNow,
  listSessions: () => { void readyPins().then(() => openList('s', allItems())); },
  listWaiting: needInput,
  rewind,
  usage: showUsageSheet,
  toggleRow: () => { const t = nearest(rowToggles(), mid(scroller())); if (t) t.click(); else toast('開閉できる行がありません'); },
  yank,
  dump: dumpNow,
  help: () => sheet('キー一覧', helpText(VERSION, selfState.missing, selfState.note), { items: helpItems(VERSION, selfState.missing, selfState.note) }),
};

export const ACTIONS: Partial<Record<Act, (c: Ctx) => void>> = Object.fromEntries(
  Object.entries(RAW).map(([k, f]) => [k, SCROLLY.includes(k as Act) ? (c: Ctx) => { scrollGen++; f!(c); } : f]),
);
