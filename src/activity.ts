/*
 * Our own "latest activity" record, because the sidebar shows no timestamp. localStorage `kbd-claude.activity`
 * = { [session path]: epoch ms }, the 300 newest entries, paths only. A session is stamped when its sidebar status
 * changes to something (or between statuses), when it is visited, and when a message is sent from it. Pure parts first
 * (unit tested); no DOM import except as types.
 */
import type { Status } from './dom';

export type Activity = Record<string, number>;

const KEY = 'kbd-claude.activity';
export const ACTIVITY_CAP = 300;

/** Keep the `cap` newest entries. */
export function trimActivity(act: Activity, cap = ACTIVITY_CAP): Activity {
  const e = Object.entries(act).filter(([, t]) => Number.isFinite(t));
  if (e.length <= cap) return Object.fromEntries(e);
  e.sort((a, b) => b[1] - a[1]);
  return Object.fromEntries(e.slice(0, cap));
}

/** Sessions with a record first, newest first (ties keep the given order); then those without a record in the given order. */
export function sortByActivity<T extends { path: string }>(items: T[], act: Activity): T[] {
  const known = items.map((it, i) => ({ it, i, t: act[it.path] })).filter((x) => typeof x.t === 'number');
  known.sort((a, b) => b.t - a.t || a.i - b.i);
  const unknown = items.filter((it) => typeof act[it.path] !== 'number');
  return [...known.map((x) => x.it), ...unknown];
}

/** The paths to stamp, given the previously seen statuses (`seen` is updated). A row never seen before counts only when it is clearly live. */
export function statusStamps(seen: Map<string, Status>, links: Array<{ path: string; status: Status }>): string[] {
  const out: string[] = [];
  for (const l of links) {
    const prev = seen.get(l.path);
    seen.set(l.path, l.status);
    if (prev === undefined ? l.status === 'running' || l.status === 'waiting' || l.status === 'unread' : l.status !== '' && l.status !== prev) out.push(l.path);
  }
  return out;
}

export function loadActivity(): Activity {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const out: Activity = {};
    for (const [k, t] of Object.entries(v)) if (typeof t === 'number' && Number.isFinite(t)) out[k] = t;
    return out;
  } catch { return {}; }
}

let lastT = 0;
export function stampAll(paths: string[], now = Date.now()): void {
  if (!paths.length) return;
  now = Math.max(now, lastT + 1); // strictly increasing, so a later event is always newer
  lastT = now;
  const act = loadActivity();
  for (const p of paths) act[p] = now;
  try { localStorage.setItem(KEY, JSON.stringify(trimActivity(act))); } catch { /* storage full or blocked */ }
}
export const stamp = (path: string | null): void => { if (path) stampAll([path]); };

const seen = new Map<string, Status>();
/** Called from the coalesced observer with the sidebar's links: stamps the sessions whose status just became live or changed. */
export function observeStatuses(links: Array<{ path: string; status: Status }>): void {
  stampAll(statusStamps(seen, links));
}
