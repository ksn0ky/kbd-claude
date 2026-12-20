/*
 * ASK: the official question card driven through the shared choice core. askAway (per session path) remembers
 * that the user stepped out of a pending card; it is the only stored state besides pins.
 */
import type { ChoiceCfg } from './choice';
import { card, cardItems, composer, composerEmpty, isPressed, pagePopup, scroller } from './dom';
import { mode } from './mode';
import { sheetOpen, toast } from './ui';

const LINE = 56;
const away = new Set<string>();
const path = () => location.pathname;
export const askAway = { has: () => away.has(path()), add: () => { away.add(path()); }, clear: () => { away.delete(path()); } };

let last = 0;
const isTextarea = (el: Element | undefined): boolean => el instanceof HTMLTextAreaElement;
const blur = () => { (document.activeElement as HTMLElement | null)?.blur?.(); };

function leave(): void {
  askAway.add();
  blur();
}

/** Config of the card's choice list (null when no card is pending). */
export function cardChoice(): ChoiceCfg | null {
  const c = card();
  if (!c) return null;
  const items = () => cardItems(c);
  const cfg: ChoiceCfg = {
    size: () => items().length,
    cursor: () => {
      const its = items();
      const a = document.activeElement;
      const k = a ? its.findIndex((x) => x === a || x.contains(a)) : -1;
      return k >= 0 ? k : Math.min(last, Math.max(its.length - 1, 0));
    },
    setCursor: (i) => {
      const el = items()[i];
      if (!el) return;
      last = i;
      for (const m of document.querySelectorAll('[data-kbd-sel]')) if (m !== el) m.removeAttribute('data-kbd-sel');
      el.setAttribute('data-kbd-sel', '');
      el.focus({ preventScroll: false });
    },
    onPick: (i) => {
      const el = items()[i];
      if (!el) return;
      if (isTextarea(el)) el.focus(); else el.click();
    },
    onTopEdge: () => { leave(); scroller().scrollTop -= LINE; },
    onG: () => { leave(); scroller().scrollTop = 0; },
    onEsc: leave,
  };
  return cfg;
}

/** Enter ASK on the card (clears askAway). Starts on the pressed option, else the first. */
export function enterAsk(): boolean {
  const c = card();
  const cfg = cardChoice();
  if (!c || !cfg) return false;
  const its = cardItems(c);
  if (!its.length) return false;
  askAway.clear();
  let i = its.findIndex(isPressed);
  if (i < 0) i = 0;
  if (isTextarea(its[i]) && its.length > 1) i = 0;
  cfg.setCursor(i);
  return true;
}

/** Esc inside the card's textarea: back to the card's current (non-textarea) item. */
export function backToCard(): void {
  const c = card();
  const cfg = cardChoice();
  if (!c || !cfg) { blur(); return; }
  const its = cardItems(c);
  let i = cfg.cursor();
  if (isTextarea(its[i])) i = its.length > 1 ? i - 1 : -1;
  if (i < 0) blur(); else cfg.setCursor(i);
}

/** True while focus is in an editable that sits inside the card. */
export const inCardEditable = (): boolean => {
  const c = card();
  const a = document.activeElement;
  return !!c && !!a && c.contains(a);
};

let st: { path: string; present: boolean; el: Element | null } = { path: '', present: false, el: null };
let drafted = false;

/** Called from the observer: auto-enter ASK when a card appears (absent -> present, per path). */
export function syncCard(): void {
  const c = card();
  const p = path();
  if (!c) {
    if (st.present) away.delete(st.path);
    away.delete(p);
    st = { path: p, present: false, el: null };
    drafted = false;
    return;
  }
  if (st.present && st.path === p && st.el === c) return; // a replaced card element counts as a new card
  st = { path: p, present: true, el: c };
  drafted = false;
  if (away.has(p) || sheetOpen() || pagePopup()) return;
  const a = document.activeElement;
  const m = mode();
  if (m === 'NOR' || (m === 'INS' && a === composer() && composerEmpty())) enterAsk();
  else if (m === 'INS' && !c.contains(a) && !drafted) { drafted = true; toast('質問があります: Esc で回答'); }
}
