/* Our overlay elements: the mode chip, a toast, and a text sheet (dump / key list). All carry data-kbd. */
import { OURS } from './dom';
import type { HelpItem, Mode } from './keymap';

const Z = '2147483647';
const FONT = '-apple-system, system-ui, sans-serif';

export function mk<K extends keyof HTMLElementTagNameMap>(tag: K, css: string, text = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.setAttribute(OURS, '');
  el.style.cssText = css;
  if (text) el.textContent = text;
  return el;
}

let chipEl: HTMLDivElement | null = null;
let frameEl: HTMLDivElement | null = null;
/** One colour per mode, shared by the chip and the screen frame. */
export const MODE_BG: Record<Mode, string> = { INS: '#2e9e4f', NOR: '#3d6fe0', ASK: '#f08c00', LST: '#9b51e0', TXT: '#13a3b5', POP: '#d63b3b' };
export const FRAME_PX = 3;
/** In an inactive pane of the two-pane view the frame is a thin grey line (split.ts). */
let paneInactive = false;
export function setPaneInactive(v: boolean): void { paneInactive = v; }

/** Coloured frame around the whole screen in the mode's colour (pointer-events: none, never takes a tap). */
function frame(mode: Mode): void {
  if (!frameEl || !frameEl.isConnected) {
    frameEl = mk('div', `position:fixed;inset:0;z-index:${Z};pointer-events:none;box-sizing:border-box;`);
    frameEl.setAttribute('data-kbd-frame', '');
    document.body.appendChild(frameEl);
  }
  const shadow = paneInactive ? 'inset 0 0 0 1px #888' : `inset 0 0 0 ${FRAME_PX}px ${MODE_BG[mode]}`;
  if (frameEl.style.boxShadow !== shadow) frameEl.style.boxShadow = shadow;
  const tag = paneInactive ? 'inactive' : mode;
  if (frameEl.dataset.frameMode !== tag) frameEl.dataset.frameMode = tag;
}

/** Small mode indicator on the right edge (pointer-events: none, never covers a button). `flag` = "?" when the self-check failed. */
export function chip(mode: Mode, flag = '', extra = '', usage?: { text: string; color: string }): void {
  if (!chipEl || !chipEl.isConnected) {
    chipEl = mk('div', `position:fixed;right:0;top:38%;z-index:${Z};pointer-events:none;font:600 10px/1 ui-monospace,Menlo,monospace;` +
      'padding:4px 3px;border-radius:4px 0 0 4px;opacity:.8;writing-mode:vertical-rl;letter-spacing:1px;color:#fff');
    document.body.appendChild(chipEl);
  }
  const text = mode + flag + (extra ? ' ' + extra : '') + (usage ? usage.text : '');
  const shown = chipEl.querySelector<HTMLElement>('[data-kbd-usage]');
  if (chipEl.textContent !== text || (shown?.style.color || '') !== (usage ? usage.color : '')) {
    chipEl.textContent = mode + flag + (extra ? ' ' + extra : '');
    if (usage) {
      const s = mk('span', usage.color ? `color:${usage.color}` : '', usage.text);
      s.setAttribute('data-kbd-usage', '');
      chipEl.appendChild(s);
    }
  }
  chipEl.style.background = MODE_BG[mode];
  if (chipEl.dataset.mode !== mode) chipEl.dataset.mode = mode;
  frame(mode);
}

let toastTimer = 0;
export function toast(text: string, ms = 2200): void {
  document.querySelectorAll('[data-kbd-toast]').forEach((e) => e.remove());
  const t = mk('div', `position:fixed;left:50%;top:22%;transform:translateX(-50%);z-index:${Z};max-width:86vw;` +
    `background:rgba(20,20,20,.92);color:#fff;font:13px/1.4 ${FONT};padding:8px 12px;border-radius:8px;pointer-events:none`, text);
  t.setAttribute('data-kbd-toast', '');
  document.body.appendChild(t);
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.remove(), ms);
}

let copyFn: (() => void) | null = null;
let sheetEl: HTMLDivElement | null = null;
let kind: 'text' | 'list' | null = null;
let onClose: (() => void) | null = null;
export const sheetOpen = (): boolean => !!sheetEl && sheetEl.isConnected;
export const sheetKind = (): 'text' | 'list' | null => (sheetOpen() ? kind : null);
export function closeSheet(): void {
  sheetEl?.remove();
  sheetEl = null;
  kind = null;
  copyFn = null;
  const f = onClose;
  onClose = null;
  f?.();
}
/** Register our full-screen overlay (text sheet or list) as the open sheet; an earlier one is closed first. */
export function openOverlay(root: HTMLDivElement, k: 'text' | 'list', close?: () => void): void {
  closeSheet();
  document.body.appendChild(root);
  sheetEl = root;
  kind = k;
  onClose = close || null;
}
/** The shared full-screen backdrop used by every sheet. */
export const backdrop = (): HTMLDivElement => mk('div', `position:fixed;inset:0;z-index:${Z};background:rgba(0,0,0,.55);display:flex;flex-direction:column;` +
  'padding:calc(env(safe-area-inset-top,0px) + 8px) 8px calc(env(safe-area-inset-bottom,0px) + 8px)');

/** Our own selection outline for the card's current option (data-kbd-sel). */
export function injectStyle(): void {
  if (document.querySelector('style[data-kbd]')) return;
  const st = mk('style', '');
  st.textContent = '[data-kbd-sel]{outline:2px solid #4c8dff !important;outline-offset:2px !important}';
  document.head.appendChild(st);
}

export async function copy(text: string, ta?: HTMLTextAreaElement): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back below */ }
  if (!ta) return false;
  ta.focus();
  ta.select();
  ta.setSelectionRange(0, text.length);
  try { return document.execCommand('copy'); } catch { return false; }
}

/** The scrolling element of the open text sheet, and its Copy action (for the TXT keys). */
export const sheetScroller = (): HTMLElement | null => (sheetOpen() ? sheetEl!.querySelector<HTMLElement>('[data-kbd-scroll]') : null);
export const sheetCopy = (): void => { copyFn?.(); };

/** Scrolling that stays ours: vertical (and horizontal) panning, no chaining to the page behind. */
const SCROLL_CSS = 'overflow:auto;overscroll-behavior:contain;touch-action:pan-x pan-y;-webkit-overflow-scrolling:touch';

/** The help as wrapping rows: no horizontal overflow. Keys wrap only at " / ", descriptions wrap freely. */
function helpRows(items: HelpItem[]): HTMLDivElement {
  const box = mk('div', `flex:1;min-height:0;${SCROLL_CSS};padding:8px;background:#111;color:#ddd;font:13px/1.4 ${FONT};overflow-wrap:anywhere`);
  box.setAttribute('data-kbd-scroll', '');
  for (const x of items) {
    if (x.t === 'gap') { box.appendChild(mk('div', 'height:10px')); continue; }
    if (x.t === 'text') { box.appendChild(mk('div', 'white-space:pre-wrap', x.text.replace(/^ +/, ''))); continue; }
    if (x.t === 'head') { box.appendChild(mk('div', 'font-weight:700;color:#fff;margin:2px 0 4px', x.text)); continue; }
    const r = mk('div', 'display:grid;grid-template-columns:fit-content(45%) 1fr;gap:2px 10px;padding:2px 0;border-top:1px solid #222');
    const k = mk('div', 'font:600 12px/1.4 ui-monospace,Menlo,monospace;color:#9cf');
    x.keys.split(' / ').forEach((key, i) => {
      if (i) k.appendChild(document.createTextNode(' / '));
      k.appendChild(mk('span', 'white-space:nowrap', key));
    });
    r.append(k, mk('div', '', x.desc));
    box.appendChild(r);
  }
  return box;
}

/** Full-screen text sheet with Copy / Share / Close. With `items` the body is wrapping HTML rows (help), otherwise a pre textarea (dump). Esc closes it; keys: TXT mode. */
export function sheet(title: string, text: string, opts: { copyNow?: boolean; items?: HelpItem[] } = {}): void {
  const root = backdrop();
  const box = mk('div', `flex:1;min-height:0;display:flex;flex-direction:column;background:#1c1c1e;color:#eee;border-radius:10px;overflow:hidden;font:13px ${FONT}`);
  const head = mk('div', 'display:flex;gap:6px;align-items:center;padding:8px;border-bottom:1px solid #333');
  head.appendChild(mk('div', 'flex:1;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap', `${title}（${text.length.toLocaleString()} 文字）`));
  let ta: HTMLTextAreaElement | undefined;
  let body: HTMLElement;
  if (opts.items) body = helpRows(opts.items);
  else {
    ta = mk('textarea', `flex:1;margin:0;border:0;padding:8px;background:#111;color:#ddd;font:11px/1.35 ui-monospace,Menlo,monospace;white-space:pre;resize:none;${SCROLL_CSS}`);
    ta.readOnly = true;
    ta.wrap = 'off';
    ta.value = text;
    ta.setAttribute('data-kbd-scroll', '');
    body = ta;
  }
  const doCopy = async () => toast((await copy(text, ta)) ? 'コピーしました' : 'コピーできません。長押しで全選択してください');
  const btn = (label: string, fn: () => void) => {
    const b = mk('button', 'font:600 13px system-ui;padding:6px 10px;border-radius:6px;border:0;background:#3a3a3c;color:#fff', label);
    b.addEventListener('click', fn);
    head.appendChild(b);
  };
  btn('コピー', doCopy);
  if (navigator.share) btn('共有', () => { navigator.share({ text }).catch(() => {}); });
  btn('閉じる', closeSheet);
  box.append(head, body);
  root.appendChild(box);
  openOverlay(root, 'text');
  copyFn = () => { void doCopy(); };
  if (opts.copyNow) copy(text).then((ok) => toast(ok ? `クリップボードにコピーしました（${text.length.toLocaleString()} 文字）` : '自動コピーできませんでした。「コピー」を押してください'));
}
