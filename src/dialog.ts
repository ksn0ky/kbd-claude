/*
 * POP on an official dialog with buttons (e.g. the full-screen "quiet hours" screen): the button cursor, driven by the
 * shared choice core (choice.ts) like the ASK card. Menus and listboxes are not handled here (their keys go to the page).
 */
import type { ChoiceCfg } from './choice';
import { FULLSCREEN_DIALOG, dialogButtons, isButtonDialog, buttonLabel, pagePopup, primaryIndex } from './dom';
import { toast } from './ui';

/** The open button dialog, or null (no popup, a menu, a listbox, the sidebar, or a dialog without buttons). */
export function buttonDialog(): Element | null {
  const pop = pagePopup();
  return pop && isButtonDialog(pop) && dialogButtons(pop).length ? pop : null;
}

const mark = (el: Element | null): void => {
  for (const m of document.querySelectorAll('[data-kbd-sel]')) if (m !== el) m.removeAttribute('data-kbd-sel');
  el?.setAttribute('data-kbd-sel', '');
};

/** Config of the dialog's button cursor (null when no button dialog is open). Wraps around at both ends. */
export function dialogChoice(): ChoiceCfg | null {
  const pop = buttonDialog();
  if (!pop) return null;
  const items = () => dialogButtons(pop);
  return {
    wrap: true,
    size: () => items().length,
    cursor: () => {
      const its = items();
      const a = document.activeElement;
      const k = a ? its.findIndex((x) => x === a || x.contains(a)) : -1;
      return k >= 0 ? k : pop.matches(FULLSCREEN_DIALOG) ? primaryIndex(its) : 0; // not focused yet: the primary button
    },
    setCursor: (i) => {
      const el = items()[i];
      if (!el) return;
      mark(el);
      el.focus({ preventScroll: false });
    },
    onPick: (i) => { items()[i]?.click(); },
    onEsc: () => {},
  };
}

/** The observer found a new full-screen dialog: put the cursor on its primary button (outline + focus). */
let seen: Element | null = null;
export function syncDialog(): void {
  const pop = buttonDialog();
  if (!pop || !pop.matches(FULLSCREEN_DIALOG)) { seen = null; return; }
  if (seen === pop) return;
  seen = pop;
  const its = dialogButtons(pop);
  const a = document.activeElement;
  if (a && its.some((x) => x === a || x.contains(a))) return; // already on a button
  const el = its[primaryIndex(its)];
  if (el) { mark(el); el.focus(); }
}

/** Esc on an official full-screen dialog: it cannot be closed, so say what works. True when handled. */
export function fullscreenEsc(pop: Element): boolean {
  if (!pop.matches(FULLSCREEN_DIALOG)) return false;
  const its = dialogButtons(pop);
  const p = its[primaryIndex(its)];
  toast(p ? `全画面の案内です。Enter で「${buttonLabel(p)}」` : '全画面の案内です');
  return true;
}

/* ---- diagnostics: what happens to a tap / click on a full-screen dialog's button (device-only bug hunt) ---- */
const log: string[] = [];
let t0 = 0;
function note(s: string): void {
  if (!t0) t0 = performance.now();
  log.push(`+${Math.round(performance.now() - t0)}ms ${s}`);
  if (log.length > 24) log.splice(0, log.length - 24);
}
function onEv(e: Event): void {
  const tgt = e.target instanceof Element ? e.target : null;
  const dlg = tgt?.closest(FULLSCREEN_DIALOG);
  if (!dlg) return;
  const btn = tgt!.closest('button, a[href], [role="button"]');
  const label = btn ? buttonLabel(btn) : tgt!.tagName.toLowerCase();
  let hit = '';
  const t = (e as TouchEvent).changedTouches?.[0] || (e instanceof MouseEvent ? e : null);
  if (t && e.type !== 'click') {
    const top = document.elementFromPoint(t.clientX, t.clientY);
    hit = top === tgt || (top && tgt!.contains(top)) || (top && top.contains(tgt!)) ? ' hit=self' : ` hit=${top ? top.tagName.toLowerCase() + (top.getAttribute('data-kbd') !== null ? '[data-kbd]' : '') : 'none'}`;
  }
  const trusted = e.isTrusted ? '' : ' synthetic';
  setTimeout(() => note(`${e.type} «${label}»${trusted}${hit}${e.defaultPrevented ? ' PREVENTED' : ''}`), 0);
  if (e.type === 'click' && btn) {
    setTimeout(() => {
      const still = !!document.querySelector(FULLSCREEN_DIALOG) && dlg.isConnected;
      note(`2s after click «${label}»: dialog ${still ? 'STILL OPEN' : 'closed'} path=${location.pathname.replace(/session_\w+/, 'session_…')}`);
    }, 2000);
  }
}
export function startDialogLog(): void {
  for (const type of ['touchstart', 'touchend', 'touchcancel', 'pointerdown', 'pointerup', 'pointercancel', 'mousedown', 'click']) {
    addEventListener(type, onEv, { capture: true, passive: true });
  }
}
export function dialogLine(): string {
  return `dialog taps: ${log.length ? log.join(' | ') : 'none'}`;
}
