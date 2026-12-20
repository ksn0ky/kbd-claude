/*
 * App-like look (docs/TOUCH.md §4, §5 CSS, §7): bigger invisible hit areas, larger text, 48 px session rows,
 * the usage ring at the top right, and the dump's touch line + style probe.
 * One <style data-kbd> holds §4 and §7 and is never injected when localStorage kbd-claude.skin = off.
 * Our nodes live under <body> (position: fixed), never inside the page's React tree.
 */
import { HEADER, OURS, SESSION_ROW, STYLE_PROBES, TAP_TARGETS, header, isOurs, sidebar, sidebarOpen, usageButton } from './dom';
import { openSidebar, touchStats, zoomGuard } from './touch';
import { primary, resetText, usageNow } from './usage';

const SKIN_KEY = 'kbd-claude.skin';
const SCALE_KEY = 'kbd-claude.textScale';
const Z = '2147483640';
const RING = 32;

const ls = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
export const skinOn = (): boolean => ls(SKIN_KEY) !== 'off';
export function textScale(): number {
  const n = Number(ls(SCALE_KEY));
  return ls(SCALE_KEY) && Number.isFinite(n) && n >= 80 && n <= 200 ? Math.round(n) : 112;
}

// ---- style ----
/** selector -> which pseudo-element carries the hit area ('skip': both are in use by the page). */
const taps = new Map<string, '::after' | '::before' | 'skip'>();
let unmatched = TAP_TARGETS.length;
let rowFont: string | null | undefined; // undefined: sidebar not seen yet; null: the page has no --df-row-font
let styleEl: HTMLStyleElement | null = null;
let lastCss = '';

const usesPseudo = (el: Element, p: '::after' | '::before'): boolean => {
  const c = getComputedStyle(el, p).content;
  return !!c && c !== 'none' && c !== 'normal';
};

function css(): string {
  const out: string[] = [
    `html{-webkit-text-size-adjust:${textScale()}% !important;text-size-adjust:${textScale()}% !important}`,
    `${HEADER} [role="toolbar"]{padding-inline-end:${RING + 12}px}`,
  ];
  for (const [sel, pseudo] of taps) {
    if (pseudo === 'skip') continue;
    out.push(`:where(${sel}){position:relative}`);
    out.push(`${sel}${pseudo}{content:"";position:absolute;inset:-8px}`);
  }
  if (rowFont) {
    out.push(`#frame-peek-popover{--df-row-font:calc(${rowFont} * 1.12)}`);
    out.push(`#frame-peek-popover ${SESSION_ROW}{min-height:48px;align-items:center}`);
  }
  return out.join('\n');
}

function updateStyle(): void {
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.setAttribute(OURS, '');
    (document.head || document.documentElement).appendChild(styleEl);
  }
  const text = css();
  if (text !== lastCss) { styleEl.textContent = text; lastCss = text; }
}

/** Decide, for every selector that now has a match, which pseudo-element is free. Returns true if anything changed. */
function resolveTaps(): boolean {
  let changed = false;
  unmatched = 0;
  for (const sel of TAP_TARGETS) {
    if (taps.has(sel)) continue;
    let el: Element | null = null;
    try { el = document.querySelector(sel); } catch { /* selector unsupported here */ }
    if (!el) { unmatched++; continue; }
    taps.set(sel, !usesPseudo(el, '::after') ? '::after' : !usesPseudo(el, '::before') ? '::before' : 'skip');
    changed = true;
  }
  if (rowFont === undefined) {
    const sb = sidebar();
    if (sb) { rowFont = getComputedStyle(sb).getPropertyValue('--df-row-font').trim() || null; changed = true; }
  }
  return changed;
}

// ---- usage ring ----
let ring: HTMLButtonElement | null = null;
let ringHas = false;
let ringSheet: HTMLElement | null = null;

const level = (v: number[]): 'ok' | 'amber' | 'red' => { const m = Math.max(...v); return m >= 95 ? 'red' : m >= 80 ? 'amber' : 'ok'; };
const COLOR = { ok: 'currentColor', amber: '#f5a524', red: '#ef4444' };

function buildRing(): HTMLButtonElement {
  const b = document.createElement('button');
  b.setAttribute(OURS, '');
  b.setAttribute('data-kbd-ring', '');
  b.type = 'button';
  b.style.cssText = `position:fixed;right:8px;top:10px;width:${RING}px;height:${RING}px;z-index:${Z};padding:0;margin:0;border:0;border-radius:50%;` +
    'background:transparent;color:inherit;font:600 11px/1 -apple-system,system-ui,sans-serif;touch-action:manipulation;-webkit-tap-highlight-color:transparent;display:none';
  b.innerHTML = `<svg width="${RING}" height="${RING}" viewBox="0 0 32 32" style="position:absolute;inset:0;transform:rotate(-90deg)" aria-hidden="true">` +
    '<circle cx="16" cy="16" r="13" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="3"/>' +
    '<circle data-arc cx="16" cy="16" r="13" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>' +
    '<span data-num style="position:relative;display:block;text-align:center"></span>';
  b.addEventListener('click', () => { if (ringHas) showUsageSheet(); });
  document.body.appendChild(b);
  return b;
}

function refreshRing(): void {
  const items = location.pathname.startsWith('/code') ? usageNow().items : [];
  const first = primary(items);
  const v = items.map((i) => i.pct);
  if (!first) {
    ringHas = false;
    if (ring) ring.style.display = 'none';
    return;
  }
  if (!ring || !ring.isConnected) ring = buildRing();
  ringHas = true;
  const lv = level(v);
  const pct = Math.max(0, Math.min(100, first.pct));
  const C = 2 * Math.PI * 13;
  const arc = ring.querySelector<SVGCircleElement>('[data-arc]')!;
  arc.setAttribute('stroke-dasharray', `${(C * pct / 100).toFixed(2)} ${C.toFixed(2)}`);
  arc.setAttribute('stroke', COLOR[lv]);
  const num = ring.querySelector<HTMLElement>('[data-num]')!;
  num.textContent = String(Math.round(first.pct));
  num.style.color = lv === 'ok' ? '' : COLOR[lv];
  ring.dataset.level = lv;
  ring.setAttribute('aria-label', `使用量 ${Math.round(first.pct)}%`);
  const h = header();
  const r = h?.getBoundingClientRect();
  const mid = r && r.height > 0 ? r.top + r.height / 2 : 26; // /code home: the top 52 px band
  ring.style.top = `${Math.max(0, Math.round(mid - RING / 2))}px`;
  ring.style.display = sidebarOpen() ? 'none' : 'block'; // the sheet shows the official gauge itself
}

/** Usage changed (usage.ts): redraw the ring now instead of waiting for a DOM mutation. */
export function usageChanged(): void { if (skinOn()) refreshRing(); }

function closeRingSheet(): void { ringSheet?.remove(); ringSheet = null; }

/** The usage sheet: every item with its reset time, and the button to the official gauge. Also the `m` key. */
export function showUsageSheet(): void {
  closeRingSheet();
  const root = document.createElement('div');
  root.setAttribute(OURS, '');
  root.setAttribute('data-kbd-ringsheet', '');
  root.style.cssText = `position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center;font:15px -apple-system,system-ui,sans-serif`;
  const box = document.createElement('div');
  box.style.cssText = 'width:100%;max-width:480px;box-sizing:border-box;background:#1c1c1e;color:#eee;border-radius:14px 14px 0 0;padding:14px 16px calc(env(safe-area-inset-bottom,0px) + 14px)';
  const title = document.createElement('div');
  title.textContent = '使用量';
  title.style.cssText = 'font-weight:600;margin-bottom:8px';
  box.appendChild(title);
  const u = usageNow();
  if (!u.items.length) {
    const none = document.createElement('div');
    none.textContent = `使用量を取得できません（${u.note}）`;
    none.style.cssText = 'padding:8px 0;border-top:1px solid #333';
    box.appendChild(none);
  }
  for (const i of u.items) {
    const row = document.createElement('div');
    row.textContent = `${i.name}: ${Math.round(i.pct * 10) / 10}%` + (i.resets ? `（リセット ${resetText(i.resets)}）` : '');
    row.style.cssText = 'padding:8px 0;border-top:1px solid #333';
    box.appendChild(row);
  }
  const bar = document.createElement('div');
  bar.style.cssText = 'display:flex;gap:8px;margin-top:10px';
  const btn = (text: string, fn: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.style.cssText = 'flex:1;font:600 15px system-ui;padding:12px;border:0;border-radius:10px;background:#3a3a3c;color:#fff';
    b.addEventListener('click', fn);
    bar.appendChild(b);
  };
  btn('公式の表示', () => {
    closeRingSheet();
    openSidebar(() => usageButton()?.click());
  });
  btn('閉じる', closeRingSheet);
  box.appendChild(bar);
  root.appendChild(box);
  root.addEventListener('click', (e) => { if (e.target === root) closeRingSheet(); });
  document.body.appendChild(root);
  ringSheet = root;
}

// ---- dump ----
export function touchLine(): string {
  const skipped = Array.from(taps).filter(([, v]) => v === 'skip').map(([k]) => k);
  const active = Array.from(taps.values()).filter((v) => v !== 'skip').length;
  const vv = window.visualViewport;
  const se = document.scrollingElement;
  return `touch: doc scroll resets ${touchStats.resets}, swipes opened ${touchStats.opened}/closed ${touchStats.closed}/cancelled ${touchStats.cancelled}, ` +
    `tap targets ${active} selectors (skipped: ${skipped.join(' ; ') || 'none'}; unmatched: ${unmatched}), skin ${skinOn() ? 'on' : 'off'} text ${textScale()}%, ` +
    `viewport inner ${innerWidth}x${innerHeight} vv ${vv ? `${Math.round(vv.width)}x${Math.round(vv.height)}` : '-'} scale ${vv ? vv.scale.toFixed(2) : '-'} scrollHeight ${se ? se.scrollHeight : '-'}, ` +
    `focus zoom guard: ${zoomGuard.content || 'off'} (set ${zoomGuard.applied}x)`;
}

/** Computed look of the elements that decide "does it feel like the app": numbers only, never text. */
export function styleProbeLines(): string[] {
  const L: string[] = [];
  for (const p of STYLE_PROBES) {
    const all = Array.from(document.querySelectorAll(p.sel)).filter((e) => !isOurs(e));
    const el = all.find((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }) || all[0];
    if (!el) continue;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const fam = cs.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, '');
    L.push(`- ${p.name} ${p.sel} -> ${cs.fontSize} / ${cs.lineHeight} / ${fam} / h ${Math.round(r.height * 10) / 10}px / pad ${cs.padding}`);
  }
  const vars = ['--cds-rem-scale', '--df-row-font', '--df-phone-band'];
  const sb = sidebar();
  for (const [name, el] of [['html', document.documentElement], ['body', document.body], ['sidebar', sb]] as const) {
    if (!el) continue;
    const cs = getComputedStyle(el);
    L.push(`- vars on ${name}: ` + vars.map((v) => `${v}=${cs.getPropertyValue(v).trim() || '(unset)'}`).join(' '));
  }
  const vv = window.visualViewport;
  const cs = getComputedStyle(document.documentElement) as CSSStyleDeclaration & { webkitTextSizeAdjust?: string };
  L.push(`- visualViewport ${vv ? `${Math.round(vv.width * 10) / 10}x${Math.round(vv.height * 10) / 10} scale ${vv.scale}` : '-'}, devicePixelRatio ${devicePixelRatio}, text-size-adjust ${cs.webkitTextSizeAdjust || '-'}`);
  return L;
}

// ---- start ----
const BASE_CSS = 'html,body{overscroll-behavior:none}'; // §5, always on

export function startSkin(): void {
  const base = document.createElement('style');
  base.setAttribute(OURS, '');
  base.textContent = BASE_CSS;
  (document.head || document.documentElement).appendChild(base);
  if (!skinOn()) return;
  let timer = 0;
  const refresh = (): void => {
    timer = 0;
    if (resolveTaps() || !styleEl) updateStyle();
    refreshRing();
  };
  const kick = (): void => { if (!timer) timer = window.setTimeout(refresh, 150); };
  const ours = (n: Node): boolean => isOurs(n.nodeType === 1 ? (n as Element) : n.parentElement);
  new MutationObserver((recs) => {
    // our ring / dim / peek / sheet being added, changed or removed is not news
    if (recs.every((r) => ours(r.target) || (Array.from(r.addedNodes).concat(Array.from(r.removedNodes)).length > 0 &&
      Array.from(r.addedNodes).concat(Array.from(r.removedNodes)).every(ours)))) return;
    kick();
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-label', 'data-side-sheet'] });
  window.addEventListener('resize', kick);
  window.addEventListener('keydown', (e) => { if (ringSheet && (e.key === 'Escape')) { e.stopImmediatePropagation(); closeRingSheet(); } }, true);
  refresh();
}
