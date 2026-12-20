/*
 * Our list sheets (s: sessions, r: waiting sessions). One row per session; the cursor logic is the shared choice core.
 */
import { loadActivity, sortByActivity } from './activity';
import type { ChoiceCfg } from './choice';
import { currentSessionPath, pinnedLinks, sessionLinks, waitingFromHome } from './dom';
import type { SessionLink, Status } from './dom';
import { openSession } from './nav';
import { isPinned, setPinned } from './pins';
import { backdrop, closeSheet, mk, openOverlay, toast } from './ui';

export interface Item { path: string; title: string; status: Status; current: boolean; pinned: boolean }

const GLYPH: Record<Status, string> = { waiting: '?', running: '…', unread: '•', error: '!', '': '' };

/** `all` = every row of the list; `items` = the rows shown (`all` narrowed by the filter `q`); `cur` indexes `items`. */
let L: { kind: 's' | 'r'; all: Item[]; items: Item[]; q: string; cur: number; box: HTMLElement; bar: HTMLElement; input: HTMLInputElement } | null = null;
export const listOpen = (): boolean => !!L;

const toItem = (l: SessionLink): Item => ({ path: l.path, title: l.title, status: l.status, current: l.current, pinned: isPinned(l.path) });

/** `s`: the official pins first (display order), then the other sidebar sessions, latest activity first (no record: sidebar order, last). */
export function allItems(): Item[] {
  const links = sessionLinks();
  const by = new Map(links.map((l) => [l.path, l]));
  const out: Item[] = pinnedLinks().map((p) => toItem(by.get(p.path) || p));
  const have = new Set(out.map((i) => i.path));
  const rest = links.filter((l) => !have.has(l.path)).map(toItem);
  return out.concat(sortByActivity(rest, loadActivity()));
}

/** `r`: waiting sessions from the sidebar and the home start card, de-duplicated, the current one excluded. */
export function waitingItems(): Item[] {
  const here = currentSessionPath();
  const out = new Map<string, Item>();
  for (const l of sessionLinks()) if (l.status === 'waiting' && l.path !== here) out.set(l.path, toItem(l));
  for (const l of waitingFromHome()) if (l.path !== here && !out.has(l.path)) out.set(l.path, toItem(l));
  return Array.from(out.values());
}

/** Case-insensitive substring match on the title; titles that start with the text first, otherwise the list's own order. */
export function filterItems(all: Item[], q: string): Item[] {
  const t = q.trim().toLowerCase();
  if (!t) return all;
  const hit = all.filter((i) => i.title.toLowerCase().includes(t));
  return hit.filter((i) => i.title.toLowerCase().startsWith(t)).concat(hit.filter((i) => !i.title.toLowerCase().startsWith(t)));
}

/** Re-apply the filter to `all`; the cursor stays on the session `keep` (else the first row). */
function refilter(keep?: string): void {
  if (!L) return;
  L.items = filterItems(L.all, L.q);
  const k = keep ? L.items.findIndex((x) => x.path === keep) : -1;
  L.cur = k >= 0 ? k : 0;
}

function paint(): void {
  if (!L) return;
  const { items, cur, box } = L;
  box.textContent = '';
  if (!items.length) box.appendChild(mk('div', 'padding:16px;text-align:center;color:#999;font:14px -apple-system,system-ui,sans-serif', '一致なし'));
  items.forEach((it, i) => {
    const row = mk('div', `display:flex;gap:8px;align-items:center;padding:12px 10px;border-bottom:1px solid #2a2a2c;font:15px -apple-system,system-ui,sans-serif;` +
      `${i === cur ? 'background:#2d4a86;color:#fff' : 'color:#ddd'}`);
    row.setAttribute('data-kbd-row', String(i));
    if (i === cur) row.setAttribute('aria-current', 'true');
    const cell = (css: string, text: string) => row.appendChild(mk('span', css, text));
    cell('width:1.2em;text-align:right;opacity:.7;flex:none', i < 9 ? String(i + 1) : '');
    cell('width:1em;flex:none;color:#f5c542', it.pinned ? '★' : '');
    cell('width:1em;flex:none;font-weight:700;color:#7fd1ff', GLYPH[it.status]);
    cell('flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap', it.title);
    cell('flex:none;font-size:11px;opacity:.8', it.current ? '現在' : '');
    row.addEventListener('click', () => { if (L) { L.cur = i; paint(); cfg.onPick(i); } });
    box.appendChild(row);
  });
  box.children[cur]?.scrollIntoView({ block: 'nearest' });
}

const cfg: ChoiceCfg = {
  size: () => (L ? L.items.length : 0),
  cursor: () => (L ? L.cur : 0),
  setCursor: (i) => { if (L) { L.cur = i; paint(); } },
  onPick: (i) => {
    const it = L?.items[i];
    if (!it) return;
    closeSheet();
    openSession(it.path);
  },
  onEsc: () => {
    if (!L) return;
    if (filterFocused()) leaveFilter(); // 1st Esc: out of the field, the filter stays
    else if (L.q) clearFilter(); // 2nd: clear it
    else closeSheet(); // 3rd: close
  },
};

export const filterFocused = (): boolean => !!L && document.activeElement === L.input;
export const filterEmpty = (): boolean => !L || !L.input.value;
export const filterInput = (): HTMLInputElement | null => (L ? L.input : null);

/** `/`: show the filter field at the top of the list and focus it (the text so far stays). */
export function openFilter(): void {
  if (!L) return;
  L.bar.style.display = 'flex';
  L.input.focus();
  L.input.setSelectionRange(L.input.value.length, L.input.value.length);
}

/** Out of the field back to the list keys; an empty filter is not kept. */
export function leaveFilter(): void {
  if (!L) return;
  L.input.blur();
  if (!L.q) L.bar.style.display = 'none';
}

function clearFilter(): void {
  if (!L) return;
  const path = L.items[L.cur]?.path;
  L.q = '';
  L.input.value = '';
  L.bar.style.display = 'none';
  refilter(path);
  paint();
}

export const listChoice = (): ChoiceCfg | null => (L ? cfg : null);

export function openList(kind: 's' | 'r', items: Item[]): void {
  if (!items.length) { toast(kind === 'r' ? '入力待ちなし' : 'セッションがありません'); return; }
  const root = backdrop();
  const panel = mk('div', 'flex:1;display:flex;flex-direction:column;background:#1c1c1e;color:#eee;border-radius:10px;overflow:hidden');
  panel.appendChild(mk('div', 'padding:10px;font:600 13px system-ui;border-bottom:1px solid #333', kind === 'r' ? '入力待ち（j/k 1-9 Enter, / 絞り込み, Esc で閉じる）' : 'セッション（新しく動いた順。j/k 1-9 Enter, / 絞り込み, p ピン, Esc で閉じる）'));
  // the filter field: ours (data-kbd), font-size 16px so iOS does not zoom on focus
  const bar = mk('div', 'display:none;align-items:center;gap:6px;padding:6px 10px;border-bottom:1px solid #333;background:#232326');
  bar.appendChild(mk('span', 'font:600 16px ui-monospace,Menlo,monospace;color:#9cf', '/'));
  const input = mk('input', 'flex:1;min-width:0;border:0;outline:0;background:transparent;color:#fff;font:16px -apple-system,system-ui,sans-serif;padding:4px 0');
  input.type = 'text';
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('autocapitalize', 'none');
  input.setAttribute('autocorrect', 'off');
  input.setAttribute('spellcheck', 'false');
  input.setAttribute('enterkeyhint', 'go');
  input.setAttribute('aria-label', '絞り込み');
  input.setAttribute('data-kbd-filter', '');
  bar.appendChild(input);
  panel.appendChild(bar);
  const box = mk('div', 'flex:1;overflow-y:auto');
  panel.appendChild(box);
  root.appendChild(panel);
  let cur = items.findIndex((i) => i.current);
  if (cur < 0) cur = 0;
  openOverlay(root, 'list', () => { L = null; });
  lastRefresh = Date.now();
  L = { kind, all: items, items, q: '', cur, box, bar, input };
  input.addEventListener('input', () => { if (L) { L.q = input.value; refilter(); paint(); } }); // also during IME composition
  paint();
}

/** The sidebar changed while a list is open: rebuild it (at most every 500 ms), the cursor stays on the same session. */
const REFRESH_MS = 500;
let lastRefresh = 0;
let refreshTimer = 0;
export function refreshOpenList(): void {
  if (!L) return;
  const wait = REFRESH_MS - (Date.now() - lastRefresh);
  if (wait > 0) { if (!refreshTimer) refreshTimer = window.setTimeout(() => { refreshTimer = 0; refreshOpenList(); }, wait); return; }
  lastRefresh = Date.now();
  const list = L;
  const items = list.kind === 's' ? allItems() : waitingItems();
  if (!items.length) return; // keep what is shown rather than an empty sheet
  const sig = (a: Item[]) => a.map((i) => `${i.path}|${i.title}|${i.status}|${i.current ? 1 : 0}|${i.pinned ? 1 : 0}`).join('\n');
  if (sig(items) === sig(list.all)) return;
  const path = list.items[list.cur]?.path;
  const was = list.cur;
  list.all = items;
  refilter(path);
  if (!list.items.some((x) => x.path === path)) list.cur = Math.min(Math.max(was, 0), Math.max(list.items.length - 1, 0));
  const keep = list.box.scrollTop;
  paint();
  list.box.scrollTop = keep;
  list.box.children[list.cur]?.scrollIntoView({ block: 'nearest' });
}

/** `p` in the list: pin / unpin the selected session (officially); the cursor stays on it. */
export async function togglePinSelected(): Promise<void> {
  if (!L) return;
  const list = L;
  const it = list.items[list.cur];
  if (!it) return;
  const want = !isPinned(it.path);
  const ok = await setPinned(it.path, want);
  if (L !== list) return; // closed meanwhile
  if (ok) toast(want ? 'ピン留め' : 'ピン解除');
  if (list.kind === 's') {
    list.all = allItems();
    const was = list.cur;
    refilter(it.path);
    if (!list.items.some((x) => x.path === it.path)) list.cur = Math.min(was, Math.max(list.items.length - 1, 0));
  } else it.pinned = isPinned(it.path);
  paint();
}
