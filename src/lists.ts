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

let L: { kind: 's' | 'r'; items: Item[]; cur: number; box: HTMLElement } | null = null;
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

function paint(): void {
  if (!L) return;
  const { items, cur, box } = L;
  box.textContent = '';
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
  onEsc: () => closeSheet(),
};

export const listChoice = (): ChoiceCfg | null => (L ? cfg : null);

export function openList(kind: 's' | 'r', items: Item[]): void {
  if (!items.length) { toast(kind === 'r' ? '入力待ちなし' : 'セッションがありません'); return; }
  const root = backdrop();
  const panel = mk('div', 'flex:1;display:flex;flex-direction:column;background:#1c1c1e;color:#eee;border-radius:10px;overflow:hidden');
  panel.appendChild(mk('div', 'padding:10px;font:600 13px system-ui;border-bottom:1px solid #333', kind === 'r' ? '入力待ち（j/k 1-9 Enter, Esc で閉じる）' : 'セッション（新しく動いた順。j/k 1-9 Enter, p ピン, Esc で閉じる）'));
  const box = mk('div', 'flex:1;overflow-y:auto');
  panel.appendChild(box);
  root.appendChild(panel);
  let cur = items.findIndex((i) => i.current);
  if (cur < 0) cur = 0;
  openOverlay(root, 'list', () => { L = null; });
  lastRefresh = Date.now();
  L = { kind, items, cur, box };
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
  if (sig(items) === sig(list.items)) return;
  const path = list.items[list.cur]?.path;
  const k = items.findIndex((x) => x.path === path);
  list.items = items;
  list.cur = k >= 0 ? k : Math.min(Math.max(list.cur, 0), items.length - 1);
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
    list.items = allItems();
    const k = list.items.findIndex((x) => x.path === it.path);
    list.cur = k >= 0 ? k : Math.min(list.cur, list.items.length - 1);
  } else it.pinned = isPinned(it.path);
  paint();
}
