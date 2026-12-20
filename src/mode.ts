/* The current mode, derived from the DOM every time (nothing stored), and the chip that shows it. */
import { card, isEditable, pagePopup } from './dom';
import type { Mode } from './keymap';
import { chip, sheetKind, sheetOpen } from './ui';
import { primary, usageNow } from './usage';

export const selfState = { missing: [] as string[], note: '' };

export function mode(): Mode {
  if (sheetOpen()) return sheetKind() === 'list' ? 'LST' : 'TXT';
  const a = document.activeElement;
  if (isEditable(a)) return 'INS';
  if (pagePopup()) return 'POP';
  const c = card();
  if (c && a && c.contains(a)) return 'ASK';
  return 'NOR';
}

/** Chip: mode, "?" when the self-check found a missing part, and the usage readout. */
export function refreshChip(): void {
  const u = usageNow();
  const p = u.source === 'none' ? undefined : primary(u.items);
  const seg = p ? { text: ` · ${Math.round(p.pct)}%`, color: p.pct >= 95 ? '#ef4444' : p.pct >= 80 ? '#f5a524' : '' } : undefined;
  chip(mode(), selfState.missing.length ? '?' : '', '', seg);
  // drop our selection outline when focus has left the marked option
  for (const m of document.querySelectorAll('[data-kbd-sel]')) if (m !== document.activeElement) m.removeAttribute('data-kbd-sel');
}
