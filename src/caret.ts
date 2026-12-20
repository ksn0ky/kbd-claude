/*
 * Ctrl+h/j/k/l inside an editable: move the caret like the arrow keys (the page never sees the key: Ctrl+H would
 * delete, Ctrl+K kill the line). Contenteditable uses Selection.modify; text controls use setSelectionRange,
 * up/down by logical lines of `value` (keeping the column).
 */
import { ARROW_OF } from './keymap';

export type Dir = 'h' | 'j' | 'k' | 'l';

function moveText(el: HTMLInputElement | HTMLTextAreaElement, d: Dir): void {
  const v = el.value;
  const s = el.selectionStart ?? v.length;
  const e = el.selectionEnd ?? s;
  const focus = el.selectionDirection === 'backward' ? s : e;
  let pos = focus;
  if (d === 'h') pos = s !== e ? s : Math.max(0, s - 1);
  else if (d === 'l') pos = s !== e ? e : Math.min(v.length, e + 1);
  else if (el instanceof HTMLInputElement) pos = d === 'k' ? 0 : v.length;
  else {
    const ls = v.lastIndexOf('\n', focus - 1) + 1; // start of the focus line
    const col = focus - ls;
    if (d === 'k') {
      if (ls === 0) pos = 0;
      else { const ps = v.lastIndexOf('\n', ls - 2) + 1; pos = Math.min(ps + col, ls - 1); }
    } else {
      const nl = v.indexOf('\n', focus);
      if (nl < 0) pos = v.length;
      else { const ne = v.indexOf('\n', nl + 1); pos = Math.min(nl + 1 + col, ne < 0 ? v.length : ne); }
    }
  }
  el.setSelectionRange(pos, pos);
}

function moveRich(el: HTMLElement, d: Dir): void {
  const sel = getSelection() as (Selection & { modify?: (a: string, b: string, c: string) => void }) | null;
  if (!sel) return;
  if (!sel.anchorNode || !el.contains(sel.anchorNode)) { sel.selectAllChildren(el); sel.collapseToEnd(); }
  if (!sel.isCollapsed) {
    if (d === 'h') { sel.collapseToStart(); return; }
    if (d === 'l') { sel.collapseToEnd(); return; }
    sel.collapse(sel.focusNode, sel.focusOffset);
  }
  sel.modify?.('move', d === 'h' || d === 'k' ? 'backward' : 'forward', d === 'h' || d === 'l' ? 'character' : 'line');
}

/** Move the caret of the focused editable one step in direction `d`. */
export function moveCaret(el: Element, d: Dir): void {
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
    try { moveText(el, d); } catch { /* input types without a selection */ }
  } else if (el instanceof HTMLElement) moveRich(el, d);
}

/** A synthetic arrow key (keydown + keyup) for an official popup; our own listener ignores untrusted events. */
export function sendArrow(target: Element, d: Dir): void {
  const key = ARROW_OF[d];
  const code = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }[key];
  for (const type of ['keydown', 'keyup']) {
    target.dispatchEvent(new KeyboardEvent(type, { key, code: key, keyCode: code, which: code, bubbles: true, cancelable: true, composed: true } as KeyboardEventInit));
  }
}
