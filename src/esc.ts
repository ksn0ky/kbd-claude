/* The one isEsc(), shared by the web UI and the userscript (no imports: safe to bundle anywhere). */

/** Esc, Esc (old), keyCode 27, Ctrl+[ (key "[" / code BracketLeft / keyCode 219) and Cmd+. -- all identical. */
export const isEsc = (e: KeyboardEvent): boolean =>
  e.key === 'Escape' || e.key === 'Esc' || e.key === '\x1b' || e.keyCode === 27 ||
  (e.ctrlKey && !e.metaKey && !e.altKey && (e.key === '[' || e.code === 'BracketLeft' || e.keyCode === 219)) ||
  (e.metaKey && e.key === '.');
