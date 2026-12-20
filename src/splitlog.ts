/*
 * The "split log": a small ring buffer in localStorage (same origin, so the shell and both panes write to the same one) that
 * explains the next surprise reload. Paths are hashed (/code/session_<6-char FNV-1a>), never raw: dumps go to the home server.
 */
const KEY = 'kbd-claude.splitlog';
const MAX = 40;

let who = 'normal';
/** split.ts tells us which frame this is (normal, shell, pane-a, pane-b). */
export const setLogRole = (r: string): void => { who = r; };

/** FNV-1a, 6 base-36 chars. */
export function h6(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36).padStart(6, '0').slice(-6);
}
/** /code/session_ABC -> /code/session_<hash>. Anything after the id is dropped. */
export const hp = (p: string): string => {
  const m = /^(\/code\/session_)([A-Za-z0-9_-]+)/.exec(p);
  return m ? m[1] + h6(m[2]) : /^\/code(\/|$)/.test(p) ? '/code' + (p.length > 5 ? '/…' : '') : '/other';
};

function read(): string[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; }
}
export function slog(event: string, facts = ''): void {
  try {
    const l = read();
    l.push(`${new Date().toISOString()} ${who} ${event}${facts ? ' ' + facts : ''}`);
    localStorage.setItem(KEY, JSON.stringify(l.slice(-MAX)));
  } catch { /* no storage */ }
}
export const splitLogLines = (): string[] => read();
export const navType = (): string => {
  try { return (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type || '?'; } catch { return '?'; }
};
export const viewFacts = (): string => {
  let o = '-';
  try { o = screen.orientation?.type || '-'; } catch { /* old Safari */ }
  return `${innerWidth}x${innerHeight} orient=${o} vis=${document.visibilityState}`;
};
/** visibilitychange / pagehide / pageshow, logged by every frame that calls this. */
export function logLifecycle(): void {
  document.addEventListener('visibilitychange', () => slog('visibilitychange', document.visibilityState + ' ' + viewFacts()));
  addEventListener('pagehide', (e) => slog('pagehide', `persisted=${(e as PageTransitionEvent).persisted}`));
  addEventListener('pageshow', (e) => slog('pageshow', `persisted=${(e as PageTransitionEvent).persisted} ${viewFacts()}`));
}
