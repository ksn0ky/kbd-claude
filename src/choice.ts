/*
 * The one implementation of "a vertical list of choices": cursor, edge stop, top-edge exit, digit pick,
 * Enter, g / G, Esc. The official question card (ask.ts) and our list sheets (lists.ts) both drive it and
 * differ only by the config object below. Never write a second j/k list handler.
 */

export interface ChoiceCfg {
  size(): number;
  cursor(): number;
  setCursor(i: number): void;
  onPick(i: number): void;
  /** `k` on the first item (default: stay). */
  onTopEdge?(): void;
  /** `g` (default: first item). */
  onG?(): void;
  onEsc(): void;
  /** j on the last item goes to the first, k on the first to the last (default: stop / onTopEdge). */
  wrap?: boolean;
}

export type ChoiceAct = 'next' | 'prev' | 'pick' | 'first' | 'last' | 'digit' | 'esc';

export function choiceAct(c: ChoiceCfg, act: ChoiceAct, digit = 0): void {
  if (act === 'esc') { c.onEsc(); return; }
  const n = c.size();
  if (n <= 0) return;
  const i = Math.min(Math.max(c.cursor(), 0), n - 1);
  switch (act) {
    case 'next': if (i < n - 1) c.setCursor(i + 1); else c.setCursor(c.wrap ? 0 : i); break; // stops at the last item (unless wrap)
    case 'prev': if (i > 0) c.setCursor(i - 1); else if (c.wrap) c.setCursor(n - 1); else c.onTopEdge?.(); break;
    case 'pick': c.onPick(i); break;
    case 'first': if (c.onG) c.onG(); else c.setCursor(0); break;
    case 'last': c.setCursor(n - 1); break;
    case 'digit': if (digit >= 1 && digit <= n) c.onPick(digit - 1); break;
  }
}
