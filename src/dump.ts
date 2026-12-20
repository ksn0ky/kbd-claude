/*
 * The probe's "skeleton dump": the page's structure (tags, roles, aria-*, data-*, classes, button labels),
 * never message text, with ids redacted. Stage B builds dom.ts selectors and test fixtures from these dumps.
 */
import { BANNER_META, bannerLine, urlGuard } from './banner';
import { splitLine } from './split';
import { splitLogLines } from './splitlog';
import { usageLine } from './usage';
import { styleProbeLines, touchLine } from './skin';
import { dialogLine } from './dialog';
import { composer, fullscreenNote, isOurs, pagePopup, scrollCandidates, scroller, selfCheck, visible } from './dom';

const MAX_LINES = 2500;
const LINE_W = 220;

const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'LINK', 'META', 'BR']);
/** Elements whose own label is UI text worth keeping (buttons, options, headings...). */
const LABELLED =
  'button,[role=button],[role=option],[role=menuitem],[role=menuitemradio],[role=menuitemcheckbox],[role=radio],' +
  '[role=checkbox],[role=tab],[role=switch],label,summary,legend,h1,h2,h3,h4,[role=heading]';
const KEEP_ATTR = /^(role|aria-.*|data-.*|type|name|title|placeholder|contenteditable|tabindex|disabled|open|href|for|inputmode|translate|dir)$/;
/** Attribute noise that never helps a selector (analytics payloads, hydration flags). */
const DROP_ATTR = /^data-(analytics|telemetry|track|hydrated|ga|gtm|sentry)/;

const cut = (s: string, n: number): string => (s.length > n ? s.slice(0, n) + '…' : s);

/** Redact session ids, UUIDs and other long opaque tokens. */
export const red = (s: string): string =>
  s.replace(/session_[A-Za-z0-9]{6,}/g, 'session_…')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':uuid')
    .replace(/[A-Za-z0-9_-]{24,}/g, ':id');

const squash = (s: string): string => s.replace(/\s+/g, ' ').trim();

function sig(el: Element): string {
  let out = el.tagName.toLowerCase();
  if (el.id) out += '#' + cut(red(el.id), 30);
  for (const a of Array.from(el.attributes)) {
    if (!KEEP_ATTR.test(a.name) || DROP_ATTR.test(a.name)) continue;
    let v = a.value;
    if (a.name === 'href') v = v.replace(/[?#].*$/, '');
    out += v ? `[${a.name}=${JSON.stringify(cut(red(v), 32))}]` : `[${a.name}]`;
  }
  const cls = typeof el.className === 'string' ? squash(el.className) : el.getAttribute('class') || '';
  if (cls) out += '.' + cut(cls.replace(/ /g, '.'), 60);
  return out;
}

const directText = (el: Element): number => {
  let n = 0;
  for (const c of Array.from(el.childNodes)) if (c.nodeType === 3) n += squash(c.textContent || '').length;
  return n;
};

/** " «label»" for buttons/options/headings, " txt:N" (length only) for any other element with text of its own. */
function textNote(el: Element): string {
  if (el.matches(LABELLED)) {
    const t = squash(el.textContent || '');
    return t ? ` «${cut(red(t), 40)}»` : '';
  }
  const n = directText(el);
  return n ? ` txt:${n}` : '';
}

const hidden = (el: Element): boolean => el.getClientRects().length === 0 && getComputedStyle(el).display !== 'contents';
const boring = (el: Element): boolean =>
  (el.tagName === 'DIV' || el.tagName === 'SPAN') && !el.id &&
  !Array.from(el.attributes).some((a) => a.name !== 'class' && a.name !== 'style') &&
  el.children.length === 1 && directText(el) === 0;
/** Signature used to fold runs of look-alike siblings (digits ignored). */
const shape = (el: Element): string => sig(el).replace(/\d+/g, '#');

function rect(el: Element): string {
  const r = el.getBoundingClientRect();
  return `@${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`;
}

function tree(lines: string[]): void {
  const walk = (el: Element, depth: number): void => {
    if (lines.length >= MAX_LINES) return;
    if (SKIP.has(el.tagName) || isOurs(el)) return;
    let prefix = '';
    while (boring(el)) { prefix += el.tagName.toLowerCase() + '>'; el = el.children[0]; }
    if (SKIP.has(el.tagName)) return;
    const pad = '  '.repeat(depth);
    if (el.tagName.toLowerCase() === 'svg') { lines.push(cut(pad + prefix + sig(el), LINE_W)); return; }
    if (hidden(el)) {
      lines.push(cut(`${pad}${prefix}(hidden) ${sig(el)} [${el.querySelectorAll('*').length} desc]`, LINE_W));
      return;
    }
    lines.push(cut(pad + prefix + sig(el) + textNote(el), LINE_W));
    const kids = Array.from(el.children);
    for (let i = 0; i < kids.length; i++) {
      let j = i + 1;
      const s = shape(kids[i]);
      while (j < kids.length && shape(kids[j]) === s) j++;
      const run = j - i;
      if (run >= 3) {
        walk(kids[i], depth + 1);
        walk(kids[i + 1], depth + 1);
        lines.push(`${pad}  … ×${run - 2} more like the above`);
        i = j - 1;
      } else walk(kids[i], depth + 1);
    }
  };
  walk(document.body, 0);
  if (lines.length >= MAX_LINES) lines.push(`… truncated at ${MAX_LINES} lines`);
}

export function dump(version: string): string {
  const L: string[] = [];
  const ua = navigator.userAgent.match(/(iPhone|iPad|Macintosh|Android|Linux|Windows)[^;)]*/)?.[0] || '?';
  L.push(`# kbd-claude dump (userscript ${version}) ${new Date().toISOString()}`);
  L.push(`path=${red(location.pathname)} viewport=${innerWidth}x${innerHeight} dpr=${devicePixelRatio} ua=${ua}`);
  L.push(`focused: ${document.activeElement ? sig(document.activeElement) : '-'}`);
  L.push(bannerLine(document.querySelectorAll(BANNER_META).length));
  L.push(`url guard: hash=${location.hash || '(none)'}, added ${urlGuard.added}`);
  L.push(touchLine());
  L.push(splitLine());
  L.push(usageLine());
  L.push(dialogLine());
  const pop = pagePopup();
  L.push(`page popup (keys go to the page while set): ${pop ? cut(sig(pop), 160) : 'none'}`);
  const miss = selfCheck();
  L.push(`self-check: ${fullscreenNote() || (miss.length ? 'missing ' + miss.join(', ') : 'ok')}`);

  L.push('', 'split log:', ...(splitLogLines().length ? splitLogLines().map((x) => '  ' + x) : ['  (empty)']));

  L.push('', '## composer candidates');
  for (const el of document.querySelectorAll('textarea, input, [contenteditable], [role="textbox"]')) {
    if (isOurs(el)) continue;
    L.push(`- ${cut(sig(el), 160)} ${rect(el)}${visible(el) ? '' : ' (offscreen)'}`);
  }
  const c = composer();
  L.push(`chosen composer: ${c ? cut(sig(c), 160) : 'NONE'}`);

  L.push('', '## scroll containers (largest visible first)');
  for (const s of scrollCandidates().slice(0, 12)) {
    L.push(`- ${cut(sig(s.el), 160)} ${rect(s.el)} scroll=${Math.round(s.el.scrollTop)}/${s.el.scrollHeight - s.el.clientHeight}`);
  }
  L.push(`chosen scroller: ${cut(sig(scroller()), 160)}`);

  L.push('', '## dialogs / menus / landmarks');
  for (const el of document.querySelectorAll('[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[role="radiogroup"],[role="log"],[role="navigation"],[role="complementary"],[role="main"],main,nav,aside,form,dialog')) {
    if (isOurs(el)) continue;
    L.push(`- ${cut(sig(el), 160)} ${rect(el)}${visible(el) ? '' : ' (not visible)'}`);
  }

  L.push('', '## buttons & clickables (visible, deduped)');
  const seen = new Set<string>();
  for (const el of document.querySelectorAll(`${LABELLED},a[href],[onclick],[tabindex="0"]`)) {
    if (isOurs(el) || !visible(el)) continue;
    const line = cut(sig(el), 150) + textNote(el);
    if (seen.has(line)) continue;
    seen.add(line);
    L.push(`- ${line}`);
    if (seen.size >= 250) { L.push('… (more)'); break; }
  }

  L.push('', '## data-testid values');
  const ids = new Map<string, number>();
  for (const el of document.querySelectorAll('[data-testid]')) {
    const v = red(el.getAttribute('data-testid') || '');
    ids.set(v, (ids.get(v) || 0) + 1);
  }
  L.push(ids.size ? Array.from(ids, ([k, n]) => (n > 1 ? `${k}×${n}` : k)).join(', ') : '(none)');

  L.push('', '## style probe', ...styleProbeLines());

  L.push('', '## tree (body)');
  tree(L);
  return L.join('\n');
}
