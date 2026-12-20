/*
 * The one usage source (docs/USERSCRIPT.md "Usage"). Remaining-usage numbers come from
 *  (a) claude.ai's own API  GET /api/organizations/<org>/usage  (same origin, cookies), or
 *  (b) the sidebar gauge's aria-label (button[aria-label^="Usage:"]) when the API is unavailable.
 * The API answer is cached in localStorage so the two panes of the split view do not both fetch.
 * Nothing here is shown by itself: the chip (mode.ts) and the ring / sheet (skin.ts) read usageNow().
 */
import { usageButton } from './dom';

export interface UsageItem { name: string; pct: number; resets?: string; key?: string }
export interface UsageNow { items: UsageItem[]; source: 'api' | 'dom' | 'none'; note: string }

const CACHE_KEY = 'kbd-claude.usage';
const FRESH_MS = 58_000; // "younger than 60 s": a little less, so a 60 s timer always finds the cache stale
const EVERY_MS = 60_000;
const BACKOFF_MS = 300_000;
const STALE_MS = 180_000; // an API result older than this is no longer shown as current

const NAMES: Record<string, string> = { five_hour: '5h', seven_day: '週', seven_day_opus: '週Opus', seven_day_sonnet: '週Sonnet' };

interface Cache { at: number; items: UsageItem[] }
let api: Cache | null = null;
let apiStatus = 'api: pending';
let backoffUntil = 0;
let inflight = false;
let orgId = '';
let onChange: () => void = () => {};
let lastSig = '';

const ls = (): Storage | null => { try { return localStorage; } catch { return null; } };

function readCache(): Cache | null {
  try {
    const c = JSON.parse(ls()?.getItem(CACHE_KEY) || 'null');
    if (c && typeof c.at === 'number' && Array.isArray(c.items) && c.items.length) return c as Cache;
  } catch { /* no cache */ }
  return null;
}

/** Tolerant parse: every top-level object with a numeric `utilization` is an item (one level deeper if there is none). */
export function parseUsage(json: unknown): UsageItem[] {
  const out: UsageItem[] = [];
  const scan = (o: unknown, prefix: string): void => {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return;
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
      if (!v || typeof v !== 'object') continue;
      const u = (v as { utilization?: unknown }).utilization;
      if (typeof u === 'number' && Number.isFinite(u)) {
        const r = (v as { resets_at?: unknown }).resets_at;
        const key = prefix + k;
        out.push({ key, name: NAMES[key] || key, pct: u, ...(typeof r === 'string' && r ? { resets: r } : {}) });
      }
    }
  };
  scan(json, '');
  if (!out.length && json && typeof json === 'object') for (const [k, v] of Object.entries(json as Record<string, unknown>)) scan(v, k + '.');
  return out;
}

function cookieOrg(): string {
  const m = document.cookie.match(/(?:^|;\s*)lastActiveOrg=([^;]*)/);
  if (!m) return '';
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}

async function getJson(url: string): Promise<{ ok: true; json: unknown } | { ok: false; why: string }> {
  let r: Response;
  try { r = await fetch(url, { credentials: 'include' }); } catch { return { ok: false, why: 'api: fetch error' }; }
  if (r.status !== 200) return { ok: false, why: `api: ${r.status}` };
  try { return { ok: true, json: await r.json() }; } catch { return { ok: false, why: 'api: not json' }; }
}

async function fetchApi(): Promise<void> {
  let id = cookieOrg() || orgId;
  if (!id) {
    const o = await getJson('/api/organizations');
    if (!o.ok) { fail(o.why); return; }
    const first = Array.isArray(o.json) ? o.json[0] : (o.json as { organizations?: unknown[] } | null)?.organizations?.[0];
    id = first && typeof first === 'object' && typeof (first as { uuid?: unknown }).uuid === 'string' ? (first as { uuid: string }).uuid : '';
    if (!id) { fail('api: no org'); return; }
  }
  orgId = id;
  const at = Date.now(); // the time of the request, so a 60 s timer never finds its own result "fresh"
  const r = await getJson(`/api/organizations/${encodeURIComponent(id)}/usage`);
  if (!r.ok) { fail(r.why); return; }
  const items = parseUsage(r.json);
  if (!items.length) { fail('api: no utilization'); return; }
  api = { at, items };
  apiStatus = 'api: ok';
  try { ls()?.setItem(CACHE_KEY, JSON.stringify(api)); } catch { /* full or blocked */ }
}

function fail(why: string): void {
  apiStatus = why;
  backoffUntil = Date.now() + BACKOFF_MS;
}

async function tick(): Promise<void> {
  if (inflight) return;
  const c = readCache();
  if (c && (!api || c.at > api.at)) { api = c; apiStatus = 'api: ok (cache)'; }
  if (api && Date.now() - api.at < FRESH_MS) { changed(); return; }
  if (Date.now() < backoffUntil) { changed(); return; }
  if (!/(^|\.)claude\.ai$/.test(location.hostname)) { apiStatus = 'api: skipped (not claude.ai)'; changed(); return; }
  inflight = true;
  try { await fetchApi(); } catch { fail('api: error'); } finally { inflight = false; }
  changed();
}

// ---- DOM fallback ----
const domLabel = (): string => usageButton()?.getAttribute('aria-label') || '';

export function parseLabel(label: string): UsageItem[] {
  const out: UsageItem[] = [];
  for (const part of label.replace(/^\s*Usage:\s*/i, '').split(/,\s*/)) {
    const m = part.match(/(\d+(?:\.\d+)?)\s*%/);
    if (!m || m.index === undefined) continue;
    const name = part.slice(0, m.index).replace(/[:\s]+$/, '').trim();
    out.push({ name: name || 'usage', pct: parseFloat(m[1]) });
  }
  return out;
}

export function usageNow(): UsageNow {
  if (api && Date.now() - api.at < STALE_MS) return { items: api.items, source: 'api', note: apiStatus };
  const items = parseLabel(domLabel());
  if (items.length) return { items, source: 'dom', note: apiStatus };
  return { items: [], source: 'none', note: apiStatus };
}

/** The item the chip and the ring show: the 5-hour value, else the first one. */
export const primary = (items: UsageItem[]): UsageItem | undefined => items.find((i) => i.key === 'five_hour') || items[0];

export function resetText(s: string): string {
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** The dump's `usage:` line: source, items, API status, cache age, the full DOM label. */
export function usageLine(): string {
  const u = usageNow();
  const items = u.items.map((i) => `${i.name} ${i.pct}%${i.resets ? ` (resets ${i.resets})` : ''}`).join(', ') || '-';
  const c = readCache();
  const age = c ? `${Math.round((Date.now() - c.at) / 1000)}s` : '-';
  const label = domLabel();
  return `usage: source=${u.source} items=[${items}] ${u.note}${Date.now() < backoffUntil ? ` (retry in ${Math.round((backoffUntil - Date.now()) / 1000)}s)` : ''} cache age=${age} dom-label=${label ? JSON.stringify(label) : '-'}`;
}

function changed(): void {
  const sig = JSON.stringify(usageNow());
  if (sig === lastSig) return;
  lastSig = sig;
  onChange();
}

export function startUsage(cb: () => void = () => {}): void {
  onChange = cb;
  void tick();
  setInterval(() => { void tick(); }, EVERY_MS);
  setInterval(changed, 2000); // the sidebar gauge (DOM source) changes without any event
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void tick(); });
  addEventListener('focus', () => { void tick(); });
  addEventListener('storage', (e) => {
    if (e.key !== CACHE_KEY) return;
    const c = readCache();
    if (c && (!api || c.at >= api.at)) { api = c; apiStatus = 'api: ok (cache)'; }
    changed();
  });
}
