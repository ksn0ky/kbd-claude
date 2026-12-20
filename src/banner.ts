/*
 * Safari's Smart App Banner ("Claude by Anthropic — Open in the Claude app — OPEN") is drawn by Safari
 * itself from <meta name="apple-itunes-app">. It is not a DOM element, so CSS cannot hide it: the meta
 * has to be gone before Safari reads it. Hence @run-at document-start and an observer during parsing.
 */
import { slog } from './splitlog';
export const BANNER_META = 'meta[name="apple-itunes-app" i]';
const RELOAD_KEY = 'kbd-claude.bannerReload';
const RELOAD_GAP_MS = 2 * 60 * 1000;

/** What happened to the banner meta, for the dump. `atStart` = found by the first sweep (already in the DOM when we ran). */
export const banner = {
  removed: 0, atStart: 0, parsing: 0,
  readyState: '', headKids: -1,
  reload: 'no' as 'no' | 'yes' | 'skipped (<2 min)' | 'unavailable',
};

export function bannerLine(presentNow: number): string {
  return `app banner meta: removed ${banner.removed}, present now ${presentNow}; start: readyState=${banner.readyState} head children=${banner.headKids}; ` +
    `removed at start ${banner.atStart} / while parsing ${banner.parsing}; auto reload: ${banner.reload}`;
}

const isBannerMeta = (n: Node): boolean =>
  n.nodeName === 'META' && ((n as Element).getAttribute('name') || '').toLowerCase() === 'apple-itunes-app';

export function sweep(root: ParentNode): number {
  let n = 0;
  for (const m of Array.from(root.querySelectorAll(BANNER_META))) { m.remove(); banner.removed++; n++; }
  return n;
}

/** Injection came too late (the meta was already in the DOM): Safari has probably drawn the banner. Reload once, never twice within 2 minutes. */
function reloadOnce(): void {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
    if (last && Date.now() - last < RELOAD_GAP_MS) { banner.reload = 'skipped (<2 min)'; return; }
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch { banner.reload = 'unavailable'; return; } // no storage: no way to prevent a loop
  banner.reload = 'yes';
  slog('banner reloadOnce', 'location.reload');
  location.reload();
}

export function killAppBanner(allowReload = true): void {
  banner.readyState = document.readyState;
  banner.headKids = document.head ? document.head.childElementCount : -1;
  banner.atStart = sweep(document);
  if (banner.atStart && allowReload) reloadOnce();
  const onMut = (recs: MutationRecord[]): void => {
    for (const r of recs) {
      for (const n of Array.from(r.addedNodes)) {
        if (isBannerMeta(n)) { if (n.parentNode) { (n as Element).remove(); banner.removed++; banner.parsing++; } } // may already be gone via sweep
        else if (n.nodeType === 1 && (n as Element).firstElementChild) banner.parsing += sweep(n as Element); // a subtree inserted at once
      }
    }
  };
  const mo = new MutationObserver(onMut);
  mo.observe(document, { childList: true, subtree: true });
  // Once parsed, only <head>'s own children can bring it back (client-side navigation re-adding head tags).
  const narrow = (): void => {
    onMut(mo.takeRecords());
    mo.disconnect();
    banner.parsing += sweep(document);
    if (document.head) mo.observe(document.head, { childList: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', narrow, { once: true });
  else narrow();
}

/*
 * The banner that survives the above is Safari's Universal Links banner: claude.ai's
 * /.well-known/apple-app-site-association ties "/code/*" (and more) to the Claude app, and Safari draws
 * the banner outside the page. That file's first rule is {"#": "no_universal_links", "exclude": true},
 * so a URL ending in #no_universal_links belongs to no app. Keep that fragment on the URL (only while the
 * page has no fragment of its own), without adding history entries and keeping history.state.
 */
const NO_UL = '#no_universal_links';
export const urlGuard = { added: 0 };

function addNoUL(): void {
  if (location.hash) return; // the page's own fragment (e.g. #settings): leave it alone
  try {
    history.replaceState(history.state, '', location.href.replace(/#$/, '') + NO_UL);
    urlGuard.added++;
  } catch { /* sandboxed or opaque document */ }
}

export function guardUniversalLinks(): void {
  addNoUL();
  // A content script cannot wrap the page's pushState, so compare the URL instead (a string compare every 250 ms).
  let last = location.href;
  const sync = (): void => { addNoUL(); last = location.href; };
  setInterval(() => { if (location.href !== last) sync(); }, 250);
  addEventListener('popstate', sync);
  addEventListener('hashchange', sync);
}
