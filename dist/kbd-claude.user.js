// ==UserScript==
// @name         kbd-claude
// @namespace    https://github.com/ksn0ky/kbd-claude
// @version      0.1.2612201522
// @description  Vim-style keyboard control and touch fixes for claude.ai/code on iOS Safari (Userscripts app).
// @description:ja  claude.ai/code を外付けキーボードだけで操作する（Vim 風キー）。タッチ操作の補正付き。
// @author       ksn0ky
// @license      Apache-2.0
// @match        https://claude.ai/*
// @run-at       document-start
// @inject-into  content
// @grant        none
// @updateURL    https://raw.githubusercontent.com/ksn0ky/kbd-claude/main/dist/kbd-claude.meta.js
// @downloadURL  https://raw.githubusercontent.com/ksn0ky/kbd-claude/main/dist/kbd-claude.user.js
// ==/UserScript==

(() => {
  // src/esc.ts
  var isEsc = (e) => e.key === "Escape" || e.key === "Esc" || e.key === "\x1B" || e.keyCode === 27 || e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "[" || e.code === "BracketLeft" || e.keyCode === 219) || e.metaKey && e.key === ".";

  // src/activity.ts
  var KEY = "kbd-claude.activity";
  var ACTIVITY_CAP = 300;
  function trimActivity(act, cap = ACTIVITY_CAP) {
    const e = Object.entries(act).filter(([, t]) => Number.isFinite(t));
    if (e.length <= cap) return Object.fromEntries(e);
    e.sort((a, b) => b[1] - a[1]);
    return Object.fromEntries(e.slice(0, cap));
  }
  function sortByActivity(items, act) {
    const known = items.map((it, i) => ({ it, i, t: act[it.path] })).filter((x) => typeof x.t === "number");
    known.sort((a, b) => b.t - a.t || a.i - b.i);
    const unknown = items.filter((it) => typeof act[it.path] !== "number");
    return [...known.map((x) => x.it), ...unknown];
  }
  function statusStamps(seen3, links) {
    const out = [];
    for (const l of links) {
      const prev = seen3.get(l.path);
      seen3.set(l.path, l.status);
      if (prev === void 0 ? l.status === "running" || l.status === "waiting" || l.status === "unread" : l.status !== "" && l.status !== prev) out.push(l.path);
    }
    return out;
  }
  function loadActivity() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || "null");
      if (!v || typeof v !== "object" || Array.isArray(v)) return {};
      const out = {};
      for (const [k, t] of Object.entries(v)) if (typeof t === "number" && Number.isFinite(t)) out[k] = t;
      return out;
    } catch {
      return {};
    }
  }
  var lastT = 0;
  function stampAll(paths, now = Date.now()) {
    if (!paths.length) return;
    now = Math.max(now, lastT + 1);
    lastT = now;
    const act = loadActivity();
    for (const p of paths) act[p] = now;
    try {
      localStorage.setItem(KEY, JSON.stringify(trimActivity(act)));
    } catch {
    }
  }
  var stamp = (path2) => {
    if (path2) stampAll([path2]);
  };
  var seen = /* @__PURE__ */ new Map();
  function observeStatuses(links) {
    stampAll(statusStamps(seen, links));
  }

  // src/dom.ts
  var OURS = "data-kbd";
  var isOurs = (el) => !!el && !!el.closest(`[${OURS}]`);
  var NON_TEXT_INPUT = /* @__PURE__ */ new Set(["button", "checkbox", "radio", "submit", "reset", "range", "color", "file", "image", "hidden"]);
  function isEditable(el) {
    if (!el || isOurs(el)) return false;
    if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
    if (el instanceof HTMLInputElement) return !NON_TEXT_INPUT.has(el.type) && !el.readOnly && !el.disabled;
    return el instanceof HTMLElement && el.isContentEditable;
  }
  var rendered = (el) => {
    const r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return false;
    const cv = el.checkVisibility;
    if (cv) return cv.call(el, { visibilityProperty: true, opacityProperty: true });
    const cs = getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.opacity !== "0";
  };
  var visible = (el) => {
    const r = el.getBoundingClientRect();
    return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && rendered(el);
  };
  var enabled = (el) => !el.hasAttribute("disabled") && el.getAttribute("aria-disabled") !== "true";
  var isDisabled = (el) => !enabled(el);
  function sendButton() {
    for (const el of document.querySelectorAll('button[data-testid="code-prompt-send"]')) {
      if (!isOurs(el) && !el.closest('[aria-hidden="true"]')) return el;
    }
    return null;
  }
  var COMPOSER = '[data-testid="code-prompt-input"], [data-testid="chat-input"]';
  var lowest = (els) => {
    let best = null;
    let bottom = -Infinity;
    for (const el of els) {
      const b = el.getBoundingClientRect().bottom;
      if (b > bottom) {
        bottom = b;
        best = el;
      }
    }
    return best;
  };
  function genericComposer() {
    const ok = [];
    for (const el of document.querySelectorAll('textarea, [contenteditable="true"], [contenteditable=""], [role="textbox"]')) {
      if (isOurs(el) || !isEditable(el) && el.getAttribute("role") !== "textbox") continue;
      if (el.closest("[data-approval-card-root], main[data-page]") || !visible(el)) continue;
      ok.push(el);
    }
    return lowest(ok);
  }
  function composer() {
    const vis = [];
    for (const el of document.querySelectorAll(COMPOSER)) if (visible(el)) vis.push(el);
    return lowest(vis) || genericComposer();
  }
  function composerEmpty() {
    const c = composer();
    if (!c) return true;
    const flag = c.getAttribute("data-doc-empty");
    if (flag !== null) return flag === "true";
    const v = c instanceof HTMLTextAreaElement || c instanceof HTMLInputElement ? c.value : c.textContent || "";
    return v.trim() === "";
  }
  function focusComposer() {
    const el = composer();
    if (!el) return false;
    if (popupBesidesSidebar()) return false;
    el.focus({ preventScroll: true });
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      const n = el.value.length;
      el.setSelectionRange(n, n);
    } else {
      const sel = getSelection();
      if (sel) {
        const r = document.createRange();
        r.selectNodeContents(el);
        r.collapse(false);
        sel.removeAllRanges();
        sel.addRange(r);
      }
    }
    return document.activeElement === el;
  }
  var SCROLLER = '[data-transcript-list="shared"]';
  var SIDEBAR = '#frame-peek-popover, [data-testid="sidebar"]';
  var overflowScrolls = (el) => {
    const oy = getComputedStyle(el).overflowY;
    return oy === "auto" || oy === "scroll" || oy === "overlay";
  };
  var area = (r) => Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) * Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0));
  function scrollCandidates(withSidebar = true) {
    const out = [];
    const root = document.scrollingElement;
    if (root && root.scrollHeight > root.clientHeight + 8) out.push({ el: root, area: innerWidth * innerHeight });
    for (const el of document.body.querySelectorAll("*")) {
      if (el.scrollHeight <= el.clientHeight + 8 || el.clientHeight === 0) continue;
      if (!overflowScrolls(el) || isOurs(el)) continue;
      if (!withSidebar && el.closest(SIDEBAR)) continue;
      out.push({ el, area: area(el.getBoundingClientRect()) });
    }
    return out.sort((a, b) => b.area - a.area);
  }
  var cache = null;
  function genericScroller() {
    const c = cache;
    if (c && c.href === location.href && c.el.isConnected && c.el.scrollHeight > c.el.clientHeight + 8) return c.el;
    const el = scrollCandidates(false)[0]?.el || document.scrollingElement || document.documentElement;
    cache = { el, href: location.href };
    return el;
  }
  function scroller() {
    for (const el of document.querySelectorAll(SCROLLER)) if (visible(el)) return el;
    return genericScroller();
  }
  var atBottom = (sc) => sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 4;
  var STOP = '[data-composer-stop] button[aria-label="Stop"]';
  function stopButton() {
    for (const el of document.querySelectorAll(STOP)) if (visible(el)) return el;
    return null;
  }
  function isBusy() {
    for (const el of document.querySelectorAll('[data-cds="ChatComposer"][data-busy="true"]')) if (rendered(el)) return true;
    return !!document.querySelector(STOP);
  }
  var CARD_ROOTS = "[data-question-card-slot] [data-approval-card-root], [data-inline-approval-slot] [data-approval-card-root]";
  var isSuggestionRow = (el) => !el.querySelector('button[data-cds-option], [data-cds="AskUserQuestion"]') && (el.getAttribute("aria-label") === "Suggested next actions" || !!el.querySelector('[data-testid="next-step-chip"]'));
  function card() {
    const roots = Array.from(document.querySelectorAll(CARD_ROOTS)).filter((el) => rendered(el) && !isSuggestionRow(el));
    const top = roots.filter((el) => !roots.some((o) => o !== el && o.contains(el)));
    return top[top.length - 1] || null;
  }
  function cardItems(c) {
    let items = Array.from(c.querySelectorAll("button[data-cds-option]")).filter(enabled);
    if (!items.length) {
      items = Array.from(c.querySelectorAll("button")).filter((b) => enabled(b) && rendered(b) && !b.closest('[aria-hidden="true"]'));
    }
    const ta = c.querySelector('textarea[aria-label="Something else"]') || Array.from(c.querySelectorAll("textarea")).find(rendered) || null;
    if (ta && rendered(ta)) items.push(ta);
    return items;
  }
  var isPressed = (el) => el.getAttribute("aria-pressed") === "true";
  var sidebar = () => document.querySelector(SIDEBAR);
  var sidebarOpen = () => sidebar()?.getAttribute("data-side-sheet") === "open";
  var sidebarClose = () => document.querySelector("button[data-phone-sheet-close]");
  var newSessionLink = () => document.querySelector('a[data-new-row="page"][href="/code"]');
  var SESSION_PATH = /^\/code\/session_[A-Za-z0-9_-]+$/;
  var STATUS_BY_LABEL = { "Awaiting input": "waiting", Running: "running", "Unread response": "unread", "Something went wrong": "error" };
  function currentSessionPath() {
    return SESSION_PATH.test(location.pathname) ? location.pathname : null;
  }
  var cleanTitle = (s) => (s || "").replace(/\s+/g, " ").trim();
  function rowStatus(row) {
    if (!row) return "";
    const img = row.querySelector('span[role="img"][aria-label]');
    const byLabel = img ? STATUS_BY_LABEL[img.getAttribute("aria-label") || ""] : void 0;
    if (byLabel) return byLabel;
    if (row.querySelector('[data-attention="waiting"]')) return "waiting";
    if (row.querySelector('[data-attention="unread"]')) return "unread";
    return "";
  }
  var hrefPath = (a) => (a.getAttribute("href") || "").replace(/[?#].*$/, "");
  function linkOf(a, path2) {
    const row = a.closest("li[data-row]") || a.closest("[data-row-key]");
    const title = cleanTitle(a.querySelector("span[data-plain-title]")?.textContent) || cleanTitle(a.querySelector("[data-row-label]")?.textContent) || cleanTitle(a.textContent) || path2;
    return { path: path2, title, status: rowStatus(row), current: a.getAttribute("aria-current") === "page" };
  }
  function collect(anchors) {
    const out = /* @__PURE__ */ new Map();
    for (const a of anchors) {
      const path2 = hrefPath(a);
      if (!SESSION_PATH.test(path2)) continue;
      const l = linkOf(a, path2);
      const prev = out.get(path2);
      if (prev) {
        prev.current ||= l.current;
        if (!prev.status) prev.status = l.status;
        continue;
      }
      out.set(path2, l);
    }
    return Array.from(out.values());
  }
  var SESSION_ANCHOR = 'a[data-row-main-button][href^="/code/session_"]';
  function sessionLinks() {
    return collect(document.querySelectorAll(SESSION_ANCHOR));
  }
  function waitingFromHome() {
    const out = [];
    for (const li of document.querySelectorAll('li[data-row-key^="waiting-session:"]')) {
      const id = /session_[A-Za-z0-9_-]+/.exec(li.getAttribute("data-row-key") || "")?.[0];
      if (!id) continue;
      const title = cleanTitle(li.querySelector("span[data-plain-title]")?.textContent) || cleanTitle(li.textContent).slice(0, 60) || id;
      out.push({ path: "/code/" + id, title, status: "waiting", current: false });
    }
    return out;
  }
  function sessionAnchor(path2) {
    for (const a of document.querySelectorAll(SESSION_ANCHOR)) {
      if (hrefPath(a) === path2) return a;
    }
    return null;
  }
  var PINNED = '[data-testid="sidebar-pinned"]';
  var FAMILY = "[data-pinned-family]";
  var pinnedSection = () => document.querySelector(PINNED);
  var pinnedAnchors = () => Array.from(document.querySelectorAll(`${PINNED} ${SESSION_ANCHOR}`)).filter((a) => !a.closest(FAMILY));
  var pinnedLinks = () => collect(pinnedAnchors());
  function pinnedHeadOf(path2) {
    for (const a of document.querySelectorAll(SESSION_ANCHOR)) {
      if (hrefPath(a) !== path2) continue;
      const fam = a.closest(FAMILY);
      const id = /session_[A-Za-z0-9_-]+/.exec(fam?.getAttribute("data-shifts-with") || "")?.[0] || a.closest("[data-family-head]")?.getAttribute("data-family-head");
      if (id) return "/code/" + id.replace(/^.*(session_[A-Za-z0-9_-]+)$/, "$1");
    }
    return null;
  }
  var isPinnedOfficial = (path2) => pinnedLinks().some((l) => l.path === path2);
  function pinnedToggleIfCollapsed() {
    const sec = pinnedSection();
    if (!sec) return null;
    const b = sec.querySelector("button[data-group-toggle]");
    if (!b || b.getAttribute("aria-expanded") !== "false") return null;
    return sec.querySelector(SESSION_ANCHOR) ? null : b;
  }
  function rowMenuButton(path2, preferPinned) {
    const btns = [];
    for (const a of document.querySelectorAll(SESSION_ANCHOR)) {
      if (hrefPath(a) !== path2) continue;
      const row = a.closest("[data-row-key]") || a.closest("li[data-row]");
      const b = row?.querySelector('[data-row-controls] button[aria-label^="More options for "]');
      if (b) btns.push({ b, pinned: !!a.closest(PINNED) && !a.closest(FAMILY) });
    }
    return (btns.find((x) => x.pinned === preferPinned) || btns[0])?.b || null;
  }
  function menuOf(trigger) {
    if (!trigger.isConnected || trigger.getAttribute("aria-expanded") !== "true") return null;
    const id = trigger.getAttribute("aria-controls");
    const el = id ? document.getElementById(id) : null;
    if (!el || el.closest("[data-closed], [data-ending-style]")) return null;
    return el.getAttribute("role") === "menu" ? el : el.querySelector('[role="menu"]');
  }
  function openMenu() {
    for (const el of document.querySelectorAll('[role="menu"]')) {
      if (isOurs(el) || el.closest('[data-closed], [data-ending-style], [aria-hidden="true"], main[data-page]')) continue;
      if (rendered(el)) return el;
    }
    return null;
  }
  var UNPIN = /^\s*(un-?pin|remove from pinned)\b|ピン(留め)?を?(外|解除)/i;
  var PIN = /^\s*pin\b|ピン留め(する)?$/i;
  var menuItems = (menu) => Array.from(menu.querySelectorAll('[role^="menuitem"]'));
  var itemLabel = (el) => cleanTitle(el.textContent);
  function pinMenuItem(menu, which) {
    const re = which === "pin" ? PIN : UNPIN;
    return menuItems(menu).find((el) => re.test(itemLabel(el)) || re.test(el.getAttribute("aria-label") || "")) || null;
  }
  function sessionTitle() {
    const h = document.querySelector('[data-perf-region="header"] h2[aria-label]')?.getAttribute("aria-label");
    if (h) return cleanTitle(h);
    const cur = sessionLinks().find((l) => l.current);
    return cur ? cur.title : cleanTitle(document.title);
  }
  var ROW = '[data-testid="transcript-row"]';
  var rows = () => Array.from(document.querySelectorAll(ROW)).filter(visible);
  var allRows = () => Array.from(document.querySelectorAll(ROW)).filter(rendered);
  var isUserRow = (row) => row.matches('[data-perf-row="human"]') || !!row.querySelector('[data-perf-row="human"]');
  var userRows = () => rows().filter(isUserRow);
  var rewindButton = (row) => row.querySelector('button[aria-label^="Rewind"]');
  function copyButton(row) {
    for (const sel of ['[data-testid="user-message-copy"]', 'button[aria-label="Copy"]', 'button[aria-label^="Copy"]']) {
      const b = row.querySelector(sel);
      if (b) return b;
    }
    if (row.matches('[data-last-message="true"]') || row.querySelector('[data-last-message="true"]')) {
      return document.querySelector('[data-testid="transcript-tail-actions"] button[aria-label^="Copy"]');
    }
    return null;
  }
  function rowText(row) {
    const m = row.querySelector('[data-testid="user-message"], [data-testid="assistant-message"]');
    return (m || row).textContent?.trim() || "";
  }
  var rowToggles = () => Array.from(document.querySelectorAll("button[data-cds-row-toggle]")).filter(visible);
  var POPUP = '[data-cds-overlay], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';
  function pagePopup() {
    const sb = sidebar();
    let side = null;
    for (const el of document.querySelectorAll(POPUP)) {
      if (isOurs(el)) continue;
      if (el === sb) {
        if (sidebarOpen()) side = el;
        continue;
      }
      if (el.closest('[data-closed], [data-ending-style], [aria-hidden="true"], main[data-page]')) continue;
      if (!visible(el)) continue;
      if (el.getAttribute("role") === "listbox" && !el.closest("[data-cds-overlay]")) {
        if (!el.id) continue;
        const id = CSS.escape(el.id);
        if (!document.querySelector(`[aria-controls="${id}"][aria-expanded="true"], [aria-owns="${id}"][aria-expanded="true"]`)) continue;
      }
      return el;
    }
    return side;
  }
  var isSidebar = (el) => !!el && el === sidebar();
  var FULLSCREEN_DIALOG = '[data-cds="Dialog"][data-cds-tall-window]';
  var BUTTONS = 'button, a[href], [role="button"]';
  function isButtonDialog(pop) {
    if (!pop || isSidebar(pop)) return false;
    const role2 = pop.getAttribute("role");
    if (role2 === "menu" || role2 === "listbox") return false;
    return pop.matches(FULLSCREEN_DIALOG) || role2 === "dialog" || role2 === "alertdialog";
  }
  function dialogButtons(pop) {
    return Array.from(pop.querySelectorAll(BUTTONS)).filter((el) => !isOurs(el) && !isDisabled(el) && rendered(el));
  }
  function primaryIndex(items) {
    const k = items.findIndex((el) => /open/i.test(el.textContent || ""));
    return k >= 0 ? k : 0;
  }
  var buttonLabel = (el) => (el.textContent || el.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 40);
  function fullscreenNote() {
    for (const d of document.querySelectorAll(FULLSCREEN_DIALOG)) {
      if (isOurs(d) || d.closest('[data-closed], [data-ending-style], [aria-hidden="true"]')) continue;
      const t = (d.querySelector("h1")?.textContent || d.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 60);
      return `\u516C\u5F0F\u306E\u5168\u753B\u9762\u8868\u793A\u4E2D\uFF08${t || "\u898B\u51FA\u3057\u306A\u3057"}\uFF09`;
    }
    return "";
  }
  function selfCheck() {
    if (fullscreenNote()) return [];
    const missing = [];
    const need = (name, ok) => {
      if (!ok) missing.push(name);
    };
    if (currentSessionPath()) {
      need("composer", Array.from(document.querySelectorAll(COMPOSER)).some(visible));
      need("scroller", Array.from(document.querySelectorAll(SCROLLER)).some(visible));
      need("sidebar", sidebar());
      need("sidebar trigger", document.querySelector('button[data-testid="sidebar-compact-trigger"]'));
      need("session links", document.querySelector('a[data-row-main-button][href^="/code/session_"]'));
    } else if (/^\/code\/?$/.test(location.pathname)) {
      need("composer", Array.from(document.querySelectorAll(COMPOSER)).some(visible));
      need("sidebar", sidebar());
      need("new session link", newSessionLink());
    }
    return missing;
  }
  var sidebarTrigger = () => document.querySelector('button[data-testid="sidebar-compact-trigger"]');
  var usageButton = () => {
    for (const el of document.querySelectorAll('button[aria-label^="Usage:"]')) if (!isOurs(el)) return el;
    return null;
  };
  var HEADER = '[data-perf-region="header"]';
  var header = () => document.querySelector(HEADER);
  var TAP_TARGETS = [
    'button[data-testid="sidebar-compact-trigger"]',
    "button[data-phone-sheet-close]",
    `${HEADER} [role="toolbar"] button[data-cds-icon-only]`,
    'button[data-testid="code-prompt-send"]',
    "[data-composer-stop] button",
    'button[aria-label="Add"][aria-haspopup="menu"]',
    'button[data-testid="jump-to-latest"]'
  ];
  var SESSION_ROW = 'li[data-row]:has(a[href^="/code/session_"])';
  var STYLE_PROBES = [
    { name: "prose", sel: '[data-cds="Prose"]' },
    { name: "user message", sel: '[data-testid="user-message"]' },
    { name: "composer", sel: '[data-testid="code-prompt-input"]' },
    { name: "header", sel: HEADER },
    { name: "header title", sel: `${HEADER} h2` },
    { name: "sidebar row", sel: "#frame-peek-popover li[data-row]" },
    { name: "sidebar row link", sel: "#frame-peek-popover a[data-row-main-button]" },
    { name: "html", sel: "html" },
    { name: "body", sel: "body" }
  ];
  function hScrollable(el) {
    for (let e = el; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
      if (e.scrollWidth <= e.clientWidth + 2) continue;
      const ox = getComputedStyle(e).overflowX;
      if (ox === "auto" || ox === "scroll" || ox === "overlay") return e;
    }
    return null;
  }
  function popupBesidesSidebar() {
    const p = pagePopup();
    return p && !isSidebar(p) ? p : null;
  }

  // src/ui.ts
  var Z = "2147483647";
  var FONT = "-apple-system, system-ui, sans-serif";
  function mk(tag, css2, text = "") {
    const el = document.createElement(tag);
    el.setAttribute(OURS, "");
    el.style.cssText = css2;
    if (text) el.textContent = text;
    return el;
  }
  var chipEl = null;
  var frameEl = null;
  var MODE_BG = { INS: "#2e9e4f", NOR: "#3d6fe0", ASK: "#f08c00", LST: "#9b51e0", TXT: "#13a3b5", POP: "#d63b3b" };
  var FRAME_PX = 3;
  var paneInactive = false;
  function setPaneInactive(v) {
    paneInactive = v;
  }
  function frame(mode2) {
    if (!frameEl || !frameEl.isConnected) {
      frameEl = mk("div", `position:fixed;inset:0;z-index:${Z};pointer-events:none;box-sizing:border-box;`);
      frameEl.setAttribute("data-kbd-frame", "");
      document.body.appendChild(frameEl);
    }
    const shadow = paneInactive ? "inset 0 0 0 1px #888" : `inset 0 0 0 ${FRAME_PX}px ${MODE_BG[mode2]}`;
    if (frameEl.style.boxShadow !== shadow) frameEl.style.boxShadow = shadow;
    const tag = paneInactive ? "inactive" : mode2;
    if (frameEl.dataset.frameMode !== tag) frameEl.dataset.frameMode = tag;
  }
  function chip(mode2, flag = "", extra = "", usage) {
    if (!chipEl || !chipEl.isConnected) {
      chipEl = mk("div", `position:fixed;right:0;top:38%;z-index:${Z};pointer-events:none;font:600 10px/1 ui-monospace,Menlo,monospace;padding:4px 3px;border-radius:4px 0 0 4px;opacity:.8;writing-mode:vertical-rl;letter-spacing:1px;color:#fff`);
      document.body.appendChild(chipEl);
    }
    const text = mode2 + flag + (extra ? " " + extra : "") + (usage ? usage.text : "");
    const shown = chipEl.querySelector("[data-kbd-usage]");
    if (chipEl.textContent !== text || (shown?.style.color || "") !== (usage ? usage.color : "")) {
      chipEl.textContent = mode2 + flag + (extra ? " " + extra : "");
      if (usage) {
        const s = mk("span", usage.color ? `color:${usage.color}` : "", usage.text);
        s.setAttribute("data-kbd-usage", "");
        chipEl.appendChild(s);
      }
    }
    chipEl.style.background = MODE_BG[mode2];
    if (chipEl.dataset.mode !== mode2) chipEl.dataset.mode = mode2;
    frame(mode2);
  }
  var toastTimer = 0;
  function toast(text, ms = 2200) {
    document.querySelectorAll("[data-kbd-toast]").forEach((e) => e.remove());
    const t = mk("div", `position:fixed;left:50%;top:22%;transform:translateX(-50%);z-index:${Z};max-width:86vw;background:rgba(20,20,20,.92);color:#fff;font:13px/1.4 ${FONT};padding:8px 12px;border-radius:8px;pointer-events:none`, text);
    t.setAttribute("data-kbd-toast", "");
    document.body.appendChild(t);
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => t.remove(), ms);
  }
  var copyFn = null;
  var sheetEl = null;
  var kind = null;
  var onClose = null;
  var sheetOpen = () => !!sheetEl && sheetEl.isConnected;
  var sheetKind = () => sheetOpen() ? kind : null;
  function closeSheet() {
    sheetEl?.remove();
    sheetEl = null;
    kind = null;
    copyFn = null;
    const f = onClose;
    onClose = null;
    f?.();
  }
  function openOverlay(root, k, close) {
    closeSheet();
    document.body.appendChild(root);
    sheetEl = root;
    kind = k;
    onClose = close || null;
  }
  var backdrop = () => mk("div", `position:fixed;inset:0;z-index:${Z};background:rgba(0,0,0,.55);display:flex;flex-direction:column;padding:calc(env(safe-area-inset-top,0px) + 8px) 8px calc(env(safe-area-inset-bottom,0px) + 8px)`);
  function injectStyle() {
    if (document.querySelector("style[data-kbd]")) return;
    const st2 = mk("style", "");
    st2.textContent = "[data-kbd-sel]{outline:2px solid #4c8dff !important;outline-offset:2px !important}";
    document.head.appendChild(st2);
  }
  async function copy(text, ta) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
    }
    if (!ta) return false;
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    }
  }
  var sheetScroller = () => sheetOpen() ? sheetEl.querySelector("[data-kbd-scroll]") : null;
  var sheetCopy = () => {
    copyFn?.();
  };
  var SCROLL_CSS = "overflow:auto;overscroll-behavior:contain;touch-action:pan-x pan-y;-webkit-overflow-scrolling:touch";
  function helpRows(items) {
    const box = mk("div", `flex:1;min-height:0;${SCROLL_CSS};padding:8px;background:#111;color:#ddd;font:13px/1.4 ${FONT};overflow-wrap:anywhere`);
    box.setAttribute("data-kbd-scroll", "");
    for (const x of items) {
      if (x.t === "gap") {
        box.appendChild(mk("div", "height:10px"));
        continue;
      }
      if (x.t === "text") {
        box.appendChild(mk("div", "white-space:pre-wrap", x.text.replace(/^ +/, "")));
        continue;
      }
      if (x.t === "head") {
        box.appendChild(mk("div", "font-weight:700;color:#fff;margin:2px 0 4px", x.text));
        continue;
      }
      const r = mk("div", "display:grid;grid-template-columns:fit-content(45%) 1fr;gap:2px 10px;padding:2px 0;border-top:1px solid #222");
      const k = mk("div", "font:600 12px/1.4 ui-monospace,Menlo,monospace;color:#9cf");
      x.keys.split(" / ").forEach((key, i) => {
        if (i) k.appendChild(document.createTextNode(" / "));
        k.appendChild(mk("span", "white-space:nowrap", key));
      });
      r.append(k, mk("div", "", x.desc));
      box.appendChild(r);
    }
    return box;
  }
  function sheet(title, text, opts = {}) {
    const root = backdrop();
    const box = mk("div", `flex:1;min-height:0;display:flex;flex-direction:column;background:#1c1c1e;color:#eee;border-radius:10px;overflow:hidden;font:13px ${FONT}`);
    const head = mk("div", "display:flex;gap:6px;align-items:center;padding:8px;border-bottom:1px solid #333");
    head.appendChild(mk("div", "flex:1;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap", `${title}\uFF08${text.length.toLocaleString()} \u6587\u5B57\uFF09`));
    let ta;
    let body;
    if (opts.items) body = helpRows(opts.items);
    else {
      ta = mk("textarea", `flex:1;margin:0;border:0;padding:8px;background:#111;color:#ddd;font:11px/1.35 ui-monospace,Menlo,monospace;white-space:pre;resize:none;${SCROLL_CSS}`);
      ta.readOnly = true;
      ta.wrap = "off";
      ta.value = text;
      ta.setAttribute("data-kbd-scroll", "");
      body = ta;
    }
    const doCopy = async () => toast(await copy(text, ta) ? "\u30B3\u30D4\u30FC\u3057\u307E\u3057\u305F" : "\u30B3\u30D4\u30FC\u3067\u304D\u307E\u305B\u3093\u3002\u9577\u62BC\u3057\u3067\u5168\u9078\u629E\u3057\u3066\u304F\u3060\u3055\u3044");
    const btn = (label, fn) => {
      const b = mk("button", "font:600 13px system-ui;padding:6px 10px;border-radius:6px;border:0;background:#3a3a3c;color:#fff", label);
      b.addEventListener("click", fn);
      head.appendChild(b);
    };
    btn("\u30B3\u30D4\u30FC", doCopy);
    if (navigator.share) btn("\u5171\u6709", () => {
      navigator.share({ text }).catch(() => {
      });
    });
    btn("\u9589\u3058\u308B", closeSheet);
    box.append(head, body);
    root.appendChild(box);
    openOverlay(root, "text");
    copyFn = () => {
      void doCopy();
    };
    if (opts.copyNow) copy(text).then((ok) => toast(ok ? `\u30AF\u30EA\u30C3\u30D7\u30DC\u30FC\u30C9\u306B\u30B3\u30D4\u30FC\u3057\u307E\u3057\u305F\uFF08${text.length.toLocaleString()} \u6587\u5B57\uFF09` : "\u81EA\u52D5\u30B3\u30D4\u30FC\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F\u3002\u300C\u30B3\u30D4\u30FC\u300D\u3092\u62BC\u3057\u3066\u304F\u3060\u3055\u3044"));
  }

  // src/usage.ts
  var CACHE_KEY = "kbd-claude.usage";
  var FRESH_MS = 58e3;
  var EVERY_MS = 6e4;
  var BACKOFF_MS = 3e5;
  var STALE_MS = 18e4;
  var NAMES = { five_hour: "5h", seven_day: "\u9031", seven_day_opus: "\u9031Opus", seven_day_sonnet: "\u9031Sonnet" };
  var api = null;
  var apiStatus = "api: pending";
  var backoffUntil = 0;
  var inflight = false;
  var orgId = "";
  var onChange = () => {
  };
  var lastSig = "";
  var ls = () => {
    try {
      return localStorage;
    } catch {
      return null;
    }
  };
  function readCache() {
    try {
      const c = JSON.parse(ls()?.getItem(CACHE_KEY) || "null");
      if (c && typeof c.at === "number" && Array.isArray(c.items) && c.items.length) return c;
    } catch {
    }
    return null;
  }
  function parseUsage(json) {
    const out = [];
    const scan = (o, prefix) => {
      if (!o || typeof o !== "object" || Array.isArray(o)) return;
      for (const [k, v] of Object.entries(o)) {
        if (!v || typeof v !== "object") continue;
        const u = v.utilization;
        if (typeof u === "number" && Number.isFinite(u)) {
          const r = v.resets_at;
          const key = prefix + k;
          out.push({ key, name: NAMES[key] || key, pct: u, ...typeof r === "string" && r ? { resets: r } : {} });
        }
      }
    };
    scan(json, "");
    if (!out.length && json && typeof json === "object") for (const [k, v] of Object.entries(json)) scan(v, k + ".");
    return out;
  }
  function cookieOrg() {
    const m = document.cookie.match(/(?:^|;\s*)lastActiveOrg=([^;]*)/);
    if (!m) return "";
    try {
      return decodeURIComponent(m[1]);
    } catch {
      return m[1];
    }
  }
  async function getJson(url) {
    let r;
    try {
      r = await fetch(url, { credentials: "include" });
    } catch {
      return { ok: false, why: "api: fetch error" };
    }
    if (r.status !== 200) return { ok: false, why: `api: ${r.status}` };
    try {
      return { ok: true, json: await r.json() };
    } catch {
      return { ok: false, why: "api: not json" };
    }
  }
  async function fetchApi() {
    let id = cookieOrg() || orgId;
    if (!id) {
      const o = await getJson("/api/organizations");
      if (!o.ok) {
        fail(o.why);
        return;
      }
      const first = Array.isArray(o.json) ? o.json[0] : o.json?.organizations?.[0];
      id = first && typeof first === "object" && typeof first.uuid === "string" ? first.uuid : "";
      if (!id) {
        fail("api: no org");
        return;
      }
    }
    orgId = id;
    const at = Date.now();
    const r = await getJson(`/api/organizations/${encodeURIComponent(id)}/usage`);
    if (!r.ok) {
      fail(r.why);
      return;
    }
    const items = parseUsage(r.json);
    if (!items.length) {
      fail("api: no utilization");
      return;
    }
    api = { at, items };
    apiStatus = "api: ok";
    try {
      ls()?.setItem(CACHE_KEY, JSON.stringify(api));
    } catch {
    }
  }
  function fail(why) {
    apiStatus = why;
    backoffUntil = Date.now() + BACKOFF_MS;
  }
  async function tick() {
    if (inflight) return;
    const c = readCache();
    if (c && (!api || c.at > api.at)) {
      api = c;
      apiStatus = "api: ok (cache)";
    }
    if (api && Date.now() - api.at < FRESH_MS) {
      changed();
      return;
    }
    if (Date.now() < backoffUntil) {
      changed();
      return;
    }
    if (!/(^|\.)claude\.ai$/.test(location.hostname)) {
      apiStatus = "api: skipped (not claude.ai)";
      changed();
      return;
    }
    inflight = true;
    try {
      await fetchApi();
    } catch {
      fail("api: error");
    } finally {
      inflight = false;
    }
    changed();
  }
  var domLabel = () => usageButton()?.getAttribute("aria-label") || "";
  function parseLabel(label) {
    const out = [];
    for (const part of label.replace(/^\s*Usage:\s*/i, "").split(/,\s*/)) {
      const m = part.match(/(\d+(?:\.\d+)?)\s*%/);
      if (!m || m.index === void 0) continue;
      const name = part.slice(0, m.index).replace(/[:\s]+$/, "").trim();
      out.push({ name: name || "usage", pct: parseFloat(m[1]) });
    }
    return out;
  }
  function usageNow() {
    if (api && Date.now() - api.at < STALE_MS) return { items: api.items, source: "api", note: apiStatus };
    const items = parseLabel(domLabel());
    if (items.length) return { items, source: "dom", note: apiStatus };
    return { items: [], source: "none", note: apiStatus };
  }
  var primary = (items) => items.find((i) => i.key === "five_hour") || items[0];
  function resetText(s) {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? s : d.toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
  }
  function usageLine() {
    const u = usageNow();
    const items = u.items.map((i) => `${i.name} ${i.pct}%${i.resets ? ` (resets ${i.resets})` : ""}`).join(", ") || "-";
    const c = readCache();
    const age = c ? `${Math.round((Date.now() - c.at) / 1e3)}s` : "-";
    const label = domLabel();
    return `usage: source=${u.source} items=[${items}] ${u.note}${Date.now() < backoffUntil ? ` (retry in ${Math.round((backoffUntil - Date.now()) / 1e3)}s)` : ""} cache age=${age} dom-label=${label ? JSON.stringify(label) : "-"}`;
  }
  function changed() {
    const sig2 = JSON.stringify(usageNow());
    if (sig2 === lastSig) return;
    lastSig = sig2;
    onChange();
  }
  function startUsage(cb = () => {
  }) {
    onChange = cb;
    void tick();
    setInterval(() => {
      void tick();
    }, EVERY_MS);
    setInterval(changed, 2e3);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") void tick();
    });
    addEventListener("focus", () => {
      void tick();
    });
    addEventListener("storage", (e) => {
      if (e.key !== CACHE_KEY) return;
      const c = readCache();
      if (c && (!api || c.at >= api.at)) {
        api = c;
        apiStatus = "api: ok (cache)";
      }
      changed();
    });
  }

  // src/mode.ts
  var selfState = { missing: [], note: "" };
  function mode() {
    if (sheetOpen()) return sheetKind() === "list" ? "LST" : "TXT";
    const a = document.activeElement;
    if (isEditable(a)) return "INS";
    if (pagePopup()) return "POP";
    const c = card();
    if (c && a && c.contains(a)) return "ASK";
    return "NOR";
  }
  function refreshChip() {
    const u = usageNow();
    const p = u.source === "none" ? void 0 : primary(u.items);
    const seg = p ? { text: ` \xB7 ${Math.round(p.pct)}%`, color: p.pct >= 95 ? "#ef4444" : p.pct >= 80 ? "#f5a524" : "" } : void 0;
    chip(mode(), selfState.missing.length ? "?" : "", "", seg);
    for (const m of document.querySelectorAll("[data-kbd-sel]")) if (m !== document.activeElement) m.removeAttribute("data-kbd-sel");
  }

  // src/ask.ts
  var LINE = 56;
  var away = /* @__PURE__ */ new Set();
  var path = () => location.pathname;
  var askAway = { has: () => away.has(path()), add: () => {
    away.add(path());
  }, clear: () => {
    away.delete(path());
  } };
  var last = 0;
  var isTextarea = (el) => el instanceof HTMLTextAreaElement;
  var blur = () => {
    document.activeElement?.blur?.();
  };
  function leave() {
    askAway.add();
    blur();
  }
  function cardChoice() {
    const c = card();
    if (!c) return null;
    const items = () => cardItems(c);
    const cfg2 = {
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
        for (const m of document.querySelectorAll("[data-kbd-sel]")) if (m !== el) m.removeAttribute("data-kbd-sel");
        el.setAttribute("data-kbd-sel", "");
        el.focus({ preventScroll: false });
      },
      onPick: (i) => {
        const el = items()[i];
        if (!el) return;
        if (isTextarea(el)) el.focus();
        else el.click();
      },
      onTopEdge: () => {
        leave();
        scroller().scrollTop -= LINE;
      },
      onG: () => {
        leave();
        scroller().scrollTop = 0;
      },
      onEsc: leave
    };
    return cfg2;
  }
  function enterAsk() {
    const c = card();
    const cfg2 = cardChoice();
    if (!c || !cfg2) return false;
    const its = cardItems(c);
    if (!its.length) return false;
    askAway.clear();
    let i = its.findIndex(isPressed);
    if (i < 0) i = 0;
    if (isTextarea(its[i]) && its.length > 1) i = 0;
    cfg2.setCursor(i);
    return true;
  }
  function backToCard() {
    const c = card();
    const cfg2 = cardChoice();
    if (!c || !cfg2) {
      blur();
      return;
    }
    const its = cardItems(c);
    let i = cfg2.cursor();
    if (isTextarea(its[i])) i = its.length > 1 ? i - 1 : -1;
    if (i < 0) blur();
    else cfg2.setCursor(i);
  }
  var inCardEditable = () => {
    const c = card();
    const a = document.activeElement;
    return !!c && !!a && c.contains(a);
  };
  var st = { path: "", present: false, el: null };
  var drafted = false;
  function syncCard() {
    const c = card();
    const p = path();
    if (!c) {
      if (st.present) away.delete(st.path);
      away.delete(p);
      st = { path: p, present: false, el: null };
      drafted = false;
      return;
    }
    if (st.present && st.path === p && st.el === c) return;
    st = { path: p, present: true, el: c };
    drafted = false;
    if (away.has(p) || sheetOpen() || pagePopup()) return;
    const a = document.activeElement;
    const m = mode();
    if (m === "NOR" || m === "INS" && a === composer() && composerEmpty()) enterAsk();
    else if (m === "INS" && !c.contains(a) && !drafted) {
      drafted = true;
      toast("\u8CEA\u554F\u304C\u3042\u308A\u307E\u3059: Esc \u3067\u56DE\u7B54");
    }
  }

  // src/splitlog.ts
  var KEY2 = "kbd-claude.splitlog";
  var MAX = 40;
  var who = "normal";
  var setLogRole = (r) => {
    who = r;
  };
  function h6(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36).padStart(6, "0").slice(-6);
  }
  var hp = (p) => {
    const m = /^(\/code\/session_)([A-Za-z0-9_-]+)/.exec(p);
    return m ? m[1] + h6(m[2]) : /^\/code(\/|$)/.test(p) ? "/code" + (p.length > 5 ? "/\u2026" : "") : "/other";
  };
  function read() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY2) || "[]");
      return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
    } catch {
      return [];
    }
  }
  function slog(event, facts = "") {
    try {
      const l = read();
      l.push(`${(/* @__PURE__ */ new Date()).toISOString()} ${who} ${event}${facts ? " " + facts : ""}`);
      localStorage.setItem(KEY2, JSON.stringify(l.slice(-MAX)));
    } catch {
    }
  }
  var splitLogLines = () => read();
  var navType = () => {
    try {
      return performance.getEntriesByType("navigation")[0]?.type || "?";
    } catch {
      return "?";
    }
  };
  var viewFacts = () => {
    let o = "-";
    try {
      o = screen.orientation?.type || "-";
    } catch {
    }
    return `${innerWidth}x${innerHeight} orient=${o} vis=${document.visibilityState}`;
  };
  function logLifecycle() {
    document.addEventListener("visibilitychange", () => slog("visibilitychange", document.visibilityState + " " + viewFacts()));
    addEventListener("pagehide", (e) => slog("pagehide", `persisted=${e.persisted}`));
    addEventListener("pageshow", (e) => slog("pageshow", `persisted=${e.persisted} ${viewFacts()}`));
  }

  // src/banner.ts
  var BANNER_META = 'meta[name="apple-itunes-app" i]';
  var RELOAD_KEY = "kbd-claude.bannerReload";
  var RELOAD_GAP_MS = 2 * 60 * 1e3;
  var banner = {
    removed: 0,
    atStart: 0,
    parsing: 0,
    readyState: "",
    headKids: -1,
    reload: "no"
  };
  function bannerLine(presentNow) {
    return `app banner meta: removed ${banner.removed}, present now ${presentNow}; start: readyState=${banner.readyState} head children=${banner.headKids}; removed at start ${banner.atStart} / while parsing ${banner.parsing}; auto reload: ${banner.reload}`;
  }
  var isBannerMeta = (n) => n.nodeName === "META" && (n.getAttribute("name") || "").toLowerCase() === "apple-itunes-app";
  function sweep(root) {
    let n = 0;
    for (const m of Array.from(root.querySelectorAll(BANNER_META))) {
      m.remove();
      banner.removed++;
      n++;
    }
    return n;
  }
  function reloadOnce() {
    try {
      const last2 = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
      if (last2 && Date.now() - last2 < RELOAD_GAP_MS) {
        banner.reload = "skipped (<2 min)";
        return;
      }
      sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    } catch {
      banner.reload = "unavailable";
      return;
    }
    banner.reload = "yes";
    slog("banner reloadOnce", "location.reload");
    location.reload();
  }
  function killAppBanner(allowReload = true) {
    banner.readyState = document.readyState;
    banner.headKids = document.head ? document.head.childElementCount : -1;
    banner.atStart = sweep(document);
    if (banner.atStart && allowReload) reloadOnce();
    const onMut = (recs) => {
      for (const r of recs) {
        for (const n of Array.from(r.addedNodes)) {
          if (isBannerMeta(n)) {
            if (n.parentNode) {
              n.remove();
              banner.removed++;
              banner.parsing++;
            }
          } else if (n.nodeType === 1 && n.firstElementChild) banner.parsing += sweep(n);
        }
      }
    };
    const mo = new MutationObserver(onMut);
    mo.observe(document, { childList: true, subtree: true });
    const narrow = () => {
      onMut(mo.takeRecords());
      mo.disconnect();
      banner.parsing += sweep(document);
      if (document.head) mo.observe(document.head, { childList: true });
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", narrow, { once: true });
    else narrow();
  }
  var NO_UL = "#no_universal_links";
  var urlGuard = { added: 0 };
  function addNoUL() {
    if (location.hash) return;
    try {
      history.replaceState(history.state, "", location.href.replace(/#$/, "") + NO_UL);
      urlGuard.added++;
    } catch {
    }
  }
  function guardUniversalLinks() {
    addNoUL();
    let last2 = location.href;
    const sync2 = () => {
      addNoUL();
      last2 = location.href;
    };
    setInterval(() => {
      if (location.href !== last2) sync2();
    }, 250);
    addEventListener("popstate", sync2);
    addEventListener("hashchange", sync2);
  }

  // src/pins.ts
  var HIST = "kbd-claude.history";
  var OLD_PINS = "kbd-claude.pins";
  try {
    localStorage.removeItem(OLD_PINS);
  } catch {
  }
  function load(key, fallback) {
    try {
      const v = JSON.parse(localStorage.getItem(key) || "null");
      return v ?? fallback;
    } catch {
      return fallback;
    }
  }
  function save(key, v) {
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch {
    }
  }
  var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function until(pred, ms) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (pred()) return true;
      await sleep(30);
    }
    return !!pred();
  }
  function press(el) {
    const o = { bubbles: true, cancelable: true, composed: true, button: 0, view: window };
    const p = { ...o, pointerType: "mouse", isPrimary: true, pointerId: 1 };
    el.dispatchEvent(new PointerEvent("pointerdown", { ...p, buttons: 1 }));
    el.dispatchEvent(new MouseEvent("mousedown", { ...o, buttons: 1 }));
    el.dispatchEvent(new PointerEvent("pointerup", { ...p, buttons: 0 }));
    el.dispatchEvent(new MouseEvent("mouseup", { ...o, buttons: 0 }));
    el.dispatchEvent(new MouseEvent("click", { ...o, buttons: 0 }));
  }
  var pinnedPaths = () => pinnedLinks().map((l) => l.path);
  var isPinned = (path2) => isPinnedOfficial(path2);
  function pinIndex(path2) {
    if (!path2) return -1;
    const ps = pinnedPaths();
    const i = ps.indexOf(path2);
    if (i >= 0) return i;
    const head = pinnedHeadOf(path2);
    return head ? ps.indexOf(head) : -1;
  }
  async function readyPins() {
    const b = pinnedToggleIfCollapsed();
    if (!b) return;
    press(b);
    await until(() => !pinnedToggleIfCollapsed() && pinnedLinks().length > 0, 1e3);
  }
  var busy = false;
  var FAIL = "\u516C\u5F0F\u306E\u30D4\u30F3\u7559\u3081\u3092\u64CD\u4F5C\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F";
  function closeMenu(menu) {
    const t = menu && menu.isConnected ? menu : openMenu();
    if (!t) return;
    for (const type of ["keydown", "keyup"]) {
      t.dispatchEvent(new KeyboardEvent(type, { key: "Escape", code: "Escape", keyCode: 27, bubbles: true, cancelable: true, composed: true }));
    }
  }
  async function fail2(menu, _why) {
    const m = menu || openMenu();
    closeMenu(m);
    toast(FAIL, 4e3);
  }
  async function setPinned(path2, on) {
    if (busy) {
      toast("\u51E6\u7406\u4E2D");
      return false;
    }
    busy = true;
    const prevFocus = document.activeElement;
    let openedSidebar = false;
    let menu = null;
    let lastBtn = null;
    try {
      await readyPins();
      if (isPinnedOfficial(path2) === on) return true;
      let btn = rowMenuButton(path2, !on);
      if (!btn) {
        await fail2(null, "no row menu button");
        return false;
      }
      const menuNow = () => openMenu() || (btn ? menuOf(btn) : null);
      lastBtn = btn;
      press(btn);
      if (!await until(menuNow, 600) && !sidebarOpen()) {
        const trig = sidebarTrigger();
        if (trig) {
          trig.click();
          openedSidebar = await until(sidebarOpen, 1e3);
          btn = rowMenuButton(path2, !on) || btn;
          if (!menuNow()) press(btn);
          await until(menuNow, 600);
        }
      }
      menu = menuNow();
      if (!menu) {
        await fail2(null, "menu did not open");
        return false;
      }
      const item = pinMenuItem(menu, on ? "pin" : "unpin");
      if (!item) {
        await fail2(menu, `no ${on ? "pin" : "unpin"} item`);
        return false;
      }
      press(item);
      if (!await until(() => isPinnedOfficial(path2) === on, 2e3)) {
        await fail2(menuNow(), "pinned list did not change");
        return false;
      }
      return true;
    } finally {
      if (openedSidebar && sidebarOpen()) sidebarClose()?.click();
      await until(() => !openMenu() && !(lastBtn && menuOf(lastBtn)), 600);
      if (prevFocus && prevFocus.isConnected && prevFocus !== document.body) prevFocus.focus({ preventScroll: true });
      else document.activeElement?.blur?.();
      busy = false;
    }
  }
  var getHistory = () => {
    const v = load(HIST, []);
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  };
  function previousPath(cur) {
    const h = getHistory();
    const p = cur ? h[0] === cur ? h[1] : h[0] : h[0];
    return p && p !== cur ? p : null;
  }
  function pushVisit(path2) {
    const h = getHistory();
    if (h[0] === path2) return;
    save(HIST, [path2, h[0]].filter(Boolean));
  }

  // src/nav.ts
  var NO_UL2 = "#no_universal_links";
  var sleep2 = (ms) => new Promise((r) => setTimeout(r, ms));
  async function waitFor(pred, ms, step = 50) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (pred()) return true;
      await sleep2(step);
    }
    return !!pred();
  }
  function settleMode() {
    if (card() && !askAway.has()) {
      if (enterAsk()) return;
    }
    focusComposer();
  }
  var navToken = 0;
  var lastUserKey = 0;
  addEventListener("keydown", (e) => {
    if (e.isTrusted) lastUserKey = Date.now();
  }, true);
  async function land(wantPath, token) {
    await waitFor(() => token === navToken && location.pathname === wantPath && (composer() || card()), 5e3);
    if (token !== navToken || location.pathname !== wantPath) return;
    settleMode();
    const was = document.activeElement;
    const t02 = Date.now();
    setTimeout(() => {
      const a = document.activeElement;
      if (token === navToken && location.pathname === wantPath && lastUserKey < t02 && was && was !== document.body && !was.isConnected && (!a || a === document.body)) settleMode();
    }, 500);
  }
  function openSession(path2) {
    if (location.pathname === path2) {
      navToken++;
      settleMode();
      return;
    }
    const here = currentSessionPath();
    if (here) pushVisit(here);
    pushVisit(path2);
    const a = sessionAnchor(path2);
    const token = ++navToken;
    if (!a) {
      location.assign(path2 + NO_UL2);
      return;
    }
    const from = location.pathname;
    a.click();
    setTimeout(() => {
      if (token === navToken && location.pathname === from) location.assign(path2 + NO_UL2);
    }, 1500);
    void land(path2, token);
  }
  function newSession() {
    const a = newSessionLink();
    if (a) a.click();
    else {
      location.assign("/code" + NO_UL2);
      return;
    }
    void (async () => {
      await waitFor(() => /^\/code\/?$/.test(location.pathname) && composer(), 5e3);
      focusComposer();
    })();
  }
  async function pinStep(dir) {
    await readyPins();
    const pins = pinnedPaths();
    if (!pins.length) {
      toast("\u30D4\u30F3\u304C\u3042\u308A\u307E\u305B\u3093\uFF08p \u3067\u30D4\u30F3\u7559\u3081\uFF09");
      return;
    }
    const i = pinIndex(currentSessionPath());
    const n = i < 0 ? dir > 0 ? 0 : pins.length - 1 : (i + dir + pins.length) % pins.length;
    openSession(pins[n]);
  }
  async function pinOpen(n) {
    await readyPins();
    const p = pinnedPaths()[n - 1];
    if (!p) {
      toast(`\u30D4\u30F3 ${n} \u306F\u3042\u308A\u307E\u305B\u3093`);
      return;
    }
    openSession(p);
  }
  async function unpinAndNext() {
    await readyPins();
    const cur = currentSessionPath();
    const i = pinIndex(cur);
    if (!cur || i < 0) {
      toast("\u3053\u306E\u30BB\u30C3\u30B7\u30E7\u30F3\u306F\u30D4\u30F3\u3055\u308C\u3066\u3044\u307E\u305B\u3093");
      return;
    }
    const pins = pinnedPaths();
    const head = pins[i];
    const rest = pins.filter((p) => p !== head);
    const next = rest.length ? rest[i % rest.length] : null;
    if (!await setPinned(head, false)) return;
    toast("\u30D4\u30F3\u89E3\u9664");
    if (next) openSession(next);
    else newSession();
  }
  function lastVisited() {
    const cur = currentSessionPath();
    const p = previousPath(cur);
    if (!p) {
      toast("\u524D\u306E\u30BB\u30C3\u30B7\u30E7\u30F3\u304C\u3042\u308A\u307E\u305B\u3093");
      return;
    }
    openSession(p);
  }
  function trackVisit() {
    const cur = currentSessionPath();
    if (!cur) return;
    pushVisit(cur);
    stamp(cur);
  }

  // src/skin.ts
  var SKIN_KEY = "kbd-claude.skin";
  var SCALE_KEY = "kbd-claude.textScale";
  var Z2 = "2147483640";
  var RING = 32;
  var ls2 = (k) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  };
  var skinOn = () => ls2(SKIN_KEY) !== "off";
  function textScale() {
    const n = Number(ls2(SCALE_KEY));
    return ls2(SCALE_KEY) && Number.isFinite(n) && n >= 80 && n <= 200 ? Math.round(n) : 112;
  }
  var taps = /* @__PURE__ */ new Map();
  var unmatched = TAP_TARGETS.length;
  var rowFont;
  var styleEl = null;
  var lastCss = "";
  var usesPseudo = (el, p) => {
    const c = getComputedStyle(el, p).content;
    return !!c && c !== "none" && c !== "normal";
  };
  function css() {
    const out = [
      `html{-webkit-text-size-adjust:${textScale()}% !important;text-size-adjust:${textScale()}% !important}`,
      `${HEADER} [role="toolbar"]{padding-inline-end:${RING + 12}px}`
    ];
    for (const [sel, pseudo] of taps) {
      if (pseudo === "skip") continue;
      out.push(`:where(${sel}){position:relative}`);
      out.push(`${sel}${pseudo}{content:"";position:absolute;inset:-8px}`);
    }
    if (rowFont) {
      out.push(`#frame-peek-popover{--df-row-font:calc(${rowFont} * 1.12)}`);
      out.push(`#frame-peek-popover ${SESSION_ROW}{min-height:48px;align-items:center}`);
    }
    return out.join("\n");
  }
  function updateStyle() {
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.setAttribute(OURS, "");
      (document.head || document.documentElement).appendChild(styleEl);
    }
    const text = css();
    if (text !== lastCss) {
      styleEl.textContent = text;
      lastCss = text;
    }
  }
  function resolveTaps() {
    let changed2 = false;
    unmatched = 0;
    for (const sel of TAP_TARGETS) {
      if (taps.has(sel)) continue;
      let el = null;
      try {
        el = document.querySelector(sel);
      } catch {
      }
      if (!el) {
        unmatched++;
        continue;
      }
      taps.set(sel, !usesPseudo(el, "::after") ? "::after" : !usesPseudo(el, "::before") ? "::before" : "skip");
      changed2 = true;
    }
    if (rowFont === void 0) {
      const sb = sidebar();
      if (sb) {
        rowFont = getComputedStyle(sb).getPropertyValue("--df-row-font").trim() || null;
        changed2 = true;
      }
    }
    return changed2;
  }
  var ring = null;
  var ringHas = false;
  var ringSheet = null;
  var level = (v) => {
    const m = Math.max(...v);
    return m >= 95 ? "red" : m >= 80 ? "amber" : "ok";
  };
  var COLOR = { ok: "currentColor", amber: "#f5a524", red: "#ef4444" };
  function buildRing() {
    const b = document.createElement("button");
    b.setAttribute(OURS, "");
    b.setAttribute("data-kbd-ring", "");
    b.type = "button";
    b.style.cssText = `position:fixed;right:8px;top:10px;width:${RING}px;height:${RING}px;z-index:${Z2};padding:0;margin:0;border:0;border-radius:50%;background:transparent;color:inherit;font:600 11px/1 -apple-system,system-ui,sans-serif;touch-action:manipulation;-webkit-tap-highlight-color:transparent;display:none`;
    b.innerHTML = `<svg width="${RING}" height="${RING}" viewBox="0 0 32 32" style="position:absolute;inset:0;transform:rotate(-90deg)" aria-hidden="true"><circle cx="16" cy="16" r="13" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="3"/><circle data-arc cx="16" cy="16" r="13" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg><span data-num style="position:relative;display:block;text-align:center"></span>`;
    b.addEventListener("click", () => {
      if (ringHas) showUsageSheet();
    });
    document.body.appendChild(b);
    return b;
  }
  function refreshRing() {
    const items = location.pathname.startsWith("/code") ? usageNow().items : [];
    const first = primary(items);
    const v = items.map((i) => i.pct);
    if (!first) {
      ringHas = false;
      if (ring) ring.style.display = "none";
      return;
    }
    if (!ring || !ring.isConnected) ring = buildRing();
    ringHas = true;
    const lv = level(v);
    const pct = Math.max(0, Math.min(100, first.pct));
    const C = 2 * Math.PI * 13;
    const arc = ring.querySelector("[data-arc]");
    arc.setAttribute("stroke-dasharray", `${(C * pct / 100).toFixed(2)} ${C.toFixed(2)}`);
    arc.setAttribute("stroke", COLOR[lv]);
    const num = ring.querySelector("[data-num]");
    num.textContent = String(Math.round(first.pct));
    num.style.color = lv === "ok" ? "" : COLOR[lv];
    ring.dataset.level = lv;
    ring.setAttribute("aria-label", `\u4F7F\u7528\u91CF ${Math.round(first.pct)}%`);
    const h = header();
    const r = h?.getBoundingClientRect();
    const mid2 = r && r.height > 0 ? r.top + r.height / 2 : 26;
    ring.style.top = `${Math.max(0, Math.round(mid2 - RING / 2))}px`;
    ring.style.display = sidebarOpen() ? "none" : "block";
  }
  function usageChanged() {
    if (skinOn()) refreshRing();
  }
  function closeRingSheet() {
    ringSheet?.remove();
    ringSheet = null;
  }
  function showUsageSheet() {
    closeRingSheet();
    const root = document.createElement("div");
    root.setAttribute(OURS, "");
    root.setAttribute("data-kbd-ringsheet", "");
    root.style.cssText = `position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center;font:15px -apple-system,system-ui,sans-serif`;
    const box = document.createElement("div");
    box.style.cssText = "width:100%;max-width:480px;box-sizing:border-box;background:#1c1c1e;color:#eee;border-radius:14px 14px 0 0;padding:14px 16px calc(env(safe-area-inset-bottom,0px) + 14px)";
    const title = document.createElement("div");
    title.textContent = "\u4F7F\u7528\u91CF";
    title.style.cssText = "font-weight:600;margin-bottom:8px";
    box.appendChild(title);
    const u = usageNow();
    if (!u.items.length) {
      const none = document.createElement("div");
      none.textContent = `\u4F7F\u7528\u91CF\u3092\u53D6\u5F97\u3067\u304D\u307E\u305B\u3093\uFF08${u.note}\uFF09`;
      none.style.cssText = "padding:8px 0;border-top:1px solid #333";
      box.appendChild(none);
    }
    for (const i of u.items) {
      const row = document.createElement("div");
      row.textContent = `${i.name}: ${Math.round(i.pct * 10) / 10}%` + (i.resets ? `\uFF08\u30EA\u30BB\u30C3\u30C8 ${resetText(i.resets)}\uFF09` : "");
      row.style.cssText = "padding:8px 0;border-top:1px solid #333";
      box.appendChild(row);
    }
    const bar = document.createElement("div");
    bar.style.cssText = "display:flex;gap:8px;margin-top:10px";
    const btn = (text, fn) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = text;
      b.style.cssText = "flex:1;font:600 15px system-ui;padding:12px;border:0;border-radius:10px;background:#3a3a3c;color:#fff";
      b.addEventListener("click", fn);
      bar.appendChild(b);
    };
    btn("\u516C\u5F0F\u306E\u8868\u793A", () => {
      closeRingSheet();
      openSidebar(() => usageButton()?.click());
    });
    btn("\u9589\u3058\u308B", closeRingSheet);
    box.appendChild(bar);
    root.appendChild(box);
    root.addEventListener("click", (e) => {
      if (e.target === root) closeRingSheet();
    });
    document.body.appendChild(root);
    ringSheet = root;
  }
  function touchLine() {
    const skipped = Array.from(taps).filter(([, v]) => v === "skip").map(([k]) => k);
    const active = Array.from(taps.values()).filter((v) => v !== "skip").length;
    const vv = window.visualViewport;
    const se = document.scrollingElement;
    return `touch: doc scroll resets ${touchStats.resets}, swipes opened ${touchStats.opened}/closed ${touchStats.closed}/cancelled ${touchStats.cancelled}, tap targets ${active} selectors (skipped: ${skipped.join(" ; ") || "none"}; unmatched: ${unmatched}), skin ${skinOn() ? "on" : "off"} text ${textScale()}%, viewport inner ${innerWidth}x${innerHeight} vv ${vv ? `${Math.round(vv.width)}x${Math.round(vv.height)}` : "-"} scale ${vv ? vv.scale.toFixed(2) : "-"} scrollHeight ${se ? se.scrollHeight : "-"}, focus zoom guard: ${zoomGuard.content || "off"} (set ${zoomGuard.applied}x)`;
  }
  function styleProbeLines() {
    const L2 = [];
    for (const p of STYLE_PROBES) {
      const all = Array.from(document.querySelectorAll(p.sel)).filter((e) => !isOurs(e));
      const el = all.find((e) => {
        const r2 = e.getBoundingClientRect();
        return r2.width > 0 && r2.height > 0;
      }) || all[0];
      if (!el) continue;
      const cs2 = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const fam = cs2.fontFamily.split(",")[0].trim().replace(/^["']|["']$/g, "");
      L2.push(`- ${p.name} ${p.sel} -> ${cs2.fontSize} / ${cs2.lineHeight} / ${fam} / h ${Math.round(r.height * 10) / 10}px / pad ${cs2.padding}`);
    }
    const vars = ["--cds-rem-scale", "--df-row-font", "--df-phone-band"];
    const sb = sidebar();
    for (const [name, el] of [["html", document.documentElement], ["body", document.body], ["sidebar", sb]]) {
      if (!el) continue;
      const cs2 = getComputedStyle(el);
      L2.push(`- vars on ${name}: ` + vars.map((v) => `${v}=${cs2.getPropertyValue(v).trim() || "(unset)"}`).join(" "));
    }
    const vv = window.visualViewport;
    const cs = getComputedStyle(document.documentElement);
    L2.push(`- visualViewport ${vv ? `${Math.round(vv.width * 10) / 10}x${Math.round(vv.height * 10) / 10} scale ${vv.scale}` : "-"}, devicePixelRatio ${devicePixelRatio}, text-size-adjust ${cs.webkitTextSizeAdjust || "-"}`);
    return L2;
  }
  var BASE_CSS = "html,body{overscroll-behavior:none}";
  function startSkin() {
    const base = document.createElement("style");
    base.setAttribute(OURS, "");
    base.textContent = BASE_CSS;
    (document.head || document.documentElement).appendChild(base);
    if (!skinOn()) return;
    let timer = 0;
    const refresh = () => {
      timer = 0;
      if (resolveTaps() || !styleEl) updateStyle();
      refreshRing();
    };
    const kick = () => {
      if (!timer) timer = window.setTimeout(refresh, 150);
    };
    const ours = (n) => isOurs(n.nodeType === 1 ? n : n.parentElement);
    new MutationObserver((recs) => {
      if (recs.every((r) => ours(r.target) || Array.from(r.addedNodes).concat(Array.from(r.removedNodes)).length > 0 && Array.from(r.addedNodes).concat(Array.from(r.removedNodes)).every(ours))) return;
      kick();
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-label", "data-side-sheet"] });
    window.addEventListener("resize", kick);
    window.addEventListener("keydown", (e) => {
      if (ringSheet && e.key === "Escape") {
        e.stopImmediatePropagation();
        closeRingSheet();
      }
    }, true);
    refresh();
  }

  // src/touch.ts
  var touchStats = { resets: 0, opened: 0, closed: 0, cancelled: 0 };
  var EDGE = 24;
  var LOCK_PX = 10;
  var LONG_MS = 350;
  var RATIO = 1;
  var FRACTION = 0.18;
  var V_MIN = 0.3;
  var D_MIN = 24;
  var V_WINDOW = 80;
  var ANIM_MS = 160;
  var WAIT_MS = 600;
  var BACKSTOP_MS = 1500;
  var IDLE_MS = 5e3;
  var Z3 = "2147483646";
  var frames2 = (fn) => requestAnimationFrame(() => requestAnimationFrame(fn));
  var Visual = class {
    constructor(sheet2, kind2) {
      this.sheet = sheet2;
      this.kind = kind2;
      this.attr = sheet2.getAttribute("style");
      const r = sheet2.getBoundingClientRect();
      this.W = r.width > 50 ? r.width : innerWidth;
      this.baseRight = r.width > 50 ? r.right : kind2 === "open" ? 0 : this.W;
      const cs = getComputedStyle(sheet2);
      const unpainted = cs.visibility === "hidden" || cs.display === "none" || parseFloat(cs.opacity) === 0;
      this.dim = document.createElement("div");
      this.dim.setAttribute(OURS, "");
      this.dim.setAttribute("data-kbd-dim", "");
      this.dim.style.cssText = `position:fixed;top:0;bottom:0;right:0;left:${this.baseRight}px;background:#000;opacity:0;pointer-events:none;z-index:${Z3}`;
      document.body.appendChild(this.dim);
      if (kind2 === "open" && unpainted) {
        this.peek = document.createElement("div");
        this.peek.setAttribute(OURS, "");
        this.peek.setAttribute("data-kbd-peek", "");
        this.peek.style.cssText = `position:fixed;left:0;top:0;bottom:0;width:0;overflow:hidden;background:#1c1c1e;color:#eee;z-index:${Z3};font:600 15px -apple-system,system-ui,sans-serif;white-space:nowrap;pointer-events:none`;
        const label = document.createElement("div");
        label.textContent = "\u2261 \u4E00\u89A7";
        label.style.cssText = "padding:calc(env(safe-area-inset-top,0px) + 18px) 16px";
        this.peek.appendChild(label);
        document.body.appendChild(this.peek);
      } else this.freeze();
    }
    sheet;
    kind;
    saved = /* @__PURE__ */ new Map();
    attr;
    dim;
    peek = null;
    W;
    baseRight;
    get usesPeek() {
      return !!this.peek;
    }
    put(prop, value) {
      if (!this.saved.has(prop)) this.saved.set(prop, [this.sheet.style.getPropertyValue(prop), this.sheet.style.getPropertyPriority(prop)]);
      this.sheet.style.setProperty(prop, value);
    }
    /** The page's own transition must not fight our `translate` (and must not animate our removal). */
    freeze() {
      this.put("transition", "none");
      this.put("translate", this.sheet.style.getPropertyValue("translate") || "0px 0");
    }
    clamp(x) {
      return this.kind === "open" ? Math.max(0, Math.min(this.W, x)) : Math.max(-this.W, Math.min(0, x));
    }
    set(x) {
      x = this.clamp(x);
      const progress = this.kind === "open" ? x / this.W : 1 + x / this.W;
      if (this.peek) this.peek.style.width = `${x}px`;
      else this.put("translate", `${x}px 0`);
      this.dim.style.left = `${this.baseRight + x}px`;
      this.dim.style.opacity = String(0.25 * Math.max(0, Math.min(1, progress)));
    }
    /** Animate to x, then call done (a timer, not transitionend: nothing can wait forever). */
    anim(x, done) {
      const t = `${ANIM_MS}ms ease-out`;
      void this.sheet.offsetWidth;
      this.dim.style.transition = `opacity ${t}, left ${t}`;
      if (this.peek) this.peek.style.transition = `width ${t}`;
      else this.put("transition", `translate ${t}`);
      this.set(x);
      setTimeout(done, ANIM_MS + 30);
    }
    /** Remove everything that is visible: translate, peek, dim. The sheet keeps `transition: none` until restore(). */
    release() {
      this.dim.remove();
      this.peek?.remove();
      const t = this.saved.get("translate");
      if (t) {
        this.restoreProp("translate", t);
        this.saved.delete("translate");
      }
    }
    restoreProp(prop, [v, p]) {
      if (v) this.sheet.style.setProperty(prop, v, p);
      else this.sheet.style.removeProperty(prop);
    }
    /** Put every inline style back exactly as it was (also the attribute: absent stays absent). */
    restore() {
      this.release();
      for (const [prop, val] of this.saved) this.restoreProp(prop, val);
      this.saved.clear();
      if (this.attr === null && this.sheet.getAttribute("style") === "") this.sheet.removeAttribute("style");
    }
  };
  var phase = "idle";
  var g = null;
  var backstop = 0;
  var idleTimer = 0;
  var cleanups = [];
  function idle() {
    clearTimeout(backstop);
    clearTimeout(idleTimer);
    cleanups.forEach((f) => f());
    cleanups = [];
    phase = "idle";
    g = null;
  }
  function forceCleanup() {
    g?.vis?.restore();
    idle();
  }
  function abandon() {
    if (phase === "candidate") idle();
  }
  function onStart(e) {
    if (phase !== "idle") {
      if (e.touches.length > 1 && (phase === "candidate" || phase === "locked")) cancelGesture();
      return;
    }
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    const target = e.target;
    if (!(target instanceof Element)) return;
    if (t.clientX < EDGE || t.clientX > innerWidth - EDGE) return;
    if (isOurs(target) || isEditable(target) || hScrollable(target) || popupBesidesSidebar()) return;
    const sel = getSelection();
    if (sel && !sel.isCollapsed && sel.toString() !== "") return;
    if (!sidebar()) return;
    const kind2 = sidebarOpen() ? "close" : "open";
    if (!(kind2 === "open" ? sidebarTrigger() : sidebarClose())) return;
    g = { kind: kind2, id: t.identifier, x0: t.clientX, y0: t.clientY, t0: e.timeStamp, dx: 0, samples: [{ t: e.timeStamp, x: t.clientX }], vis: null };
    phase = "candidate";
    backstop = window.setTimeout(forceCleanup, 6e4);
  }
  function find(list) {
    for (let i = 0; i < list.length; i++) if (g && list[i].identifier === g.id) return list[i];
    return null;
  }
  function armIdle() {
    clearTimeout(idleTimer);
    idleTimer = window.setTimeout(cancelGesture, IDLE_MS);
  }
  function onMove(e) {
    if (!g || phase !== "candidate" && phase !== "locked") return;
    const t = find(e.touches);
    if (!t) return;
    const dx = t.clientX - g.x0, dy = t.clientY - g.y0;
    g.samples.push({ t: e.timeStamp, x: t.clientX });
    if (g.samples.length > 12) g.samples.shift();
    if (phase === "candidate") {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < LOCK_PX) return;
      if (e.timeStamp - g.t0 > LONG_MS) return abandon();
      if (!(Math.abs(dx) > RATIO * Math.abs(dy))) return abandon();
      if (g.kind === "open" ? dx <= 0 : dx >= 0) return abandon();
      const sheet2 = sidebar();
      if (!sheet2) return abandon();
      g.vis = new Visual(sheet2, g.kind);
      phase = "locked";
      clearTimeout(backstop);
    }
    if (e.cancelable) e.preventDefault();
    g.dx = dx;
    g.vis.set(dx);
    armIdle();
  }
  function velocity(gs, endT) {
    const s = gs.samples, last2 = s[s.length - 1];
    if (endT - last2.t > V_WINDOW) return 0;
    let i = s.length - 1;
    while (i > 0 && last2.t - s[i - 1].t <= V_WINDOW) i--;
    if (i === s.length - 1 && s.length > 1) i--;
    const dt = last2.t - s[i].t;
    return dt > 0 ? (last2.x - s[i].x) / dt : 0;
  }
  function onEnd(e) {
    if (!g) return;
    if (phase === "candidate") {
      if (find(e.changedTouches)) idle();
      return;
    }
    if (phase !== "locked" || !find(e.changedTouches)) return;
    const gs = g;
    const dir = gs.kind === "open" ? 1 : -1;
    const d = dir * gs.dx;
    const commit = d >= FRACTION * innerWidth || dir * velocity(gs, e.timeStamp) >= V_MIN && d >= D_MIN;
    phase = "animating";
    clearTimeout(idleTimer);
    backstop = window.setTimeout(forceCleanup, BACKSTOP_MS);
    if (commit) finish(gs);
    else springBack(gs);
  }
  function cancelGesture() {
    if (phase === "candidate") {
      idle();
      return;
    }
    if (phase !== "locked" || !g) return;
    const gs = g;
    phase = "animating";
    clearTimeout(idleTimer);
    backstop = window.setTimeout(forceCleanup, BACKSTOP_MS);
    springBack(gs);
  }
  function springBack(gs) {
    gs.vis.anim(0, () => {
      if (g !== gs) return;
      gs.vis.restore();
      touchStats.cancelled++;
      idle();
    });
  }
  function finish(gs) {
    const vis = gs.vis;
    vis.anim(gs.kind === "open" ? vis.W : -vis.W, () => {
      if (g !== gs) return;
      const sheet2 = sidebar();
      const want = gs.kind === "open" ? "open" : "shut";
      const btn = gs.kind === "open" ? sidebarTrigger() : sidebarClose();
      if (!sheet2 || !btn) {
        vis.restore();
        touchStats.cancelled++;
        idle();
        return;
      }
      vis.freeze();
      let over = false;
      const mo = new MutationObserver(() => {
        if (sheet2.getAttribute("data-side-sheet") === want) end(true);
      });
      const timer = window.setTimeout(() => end(false), WAIT_MS);
      const end = (ok) => {
        if (over) return;
        over = true;
        mo.disconnect();
        clearTimeout(timer);
        vis.release();
        if (ok) {
          if (gs.kind === "open") touchStats.opened++;
          else touchStats.closed++;
        } else touchStats.cancelled++;
        frames2(() => {
          if (g !== gs) return;
          vis.restore();
          idle();
        });
      };
      mo.observe(sheet2, { attributes: true, attributeFilter: ["data-side-sheet"] });
      if (sheet2.getAttribute("data-side-sheet") === want) {
        end(true);
        return;
      }
      btn.click();
      if (sheet2.getAttribute("data-side-sheet") === want) end(true);
    });
  }
  function openSidebar(then) {
    if (sidebarOpen()) {
      then();
      return;
    }
    const sheet2 = sidebar(), btn = sidebarTrigger();
    if (!sheet2 || !btn) return;
    const mo = new MutationObserver(() => {
      if (!sidebarOpen()) return;
      mo.disconnect();
      clearTimeout(timer);
      requestAnimationFrame(then);
    });
    const timer = window.setTimeout(() => mo.disconnect(), WAIT_MS);
    mo.observe(sheet2, { attributes: true, attributeFilter: ["data-side-sheet"] });
    btn.click();
  }
  var softKeyboard = () => !!window.visualViewport && innerHeight - window.visualViewport.height > 150;
  var scrollTimer = 0;
  function onScroll() {
    clearTimeout(scrollTimer);
    scrollTimer = window.setTimeout(() => {
      if (!location.pathname.startsWith("/code")) return;
      if (isEditable(document.activeElement) && softKeyboard()) return;
      if (window.visualViewport && window.visualViewport.scale > 1.01) return;
      const se = document.scrollingElement;
      if (!se || se.scrollTop === 0 && se.scrollLeft === 0) return;
      window.scrollTo(0, 0);
      touchStats.resets++;
    }, 100);
  }
  var zoomGuard = { applied: 0, content: "" };
  function fixViewport() {
    let m = document.querySelector('meta[name="viewport"]');
    if (!m) {
      if (!document.head) return;
      m = document.createElement("meta");
      m.name = "viewport";
      m.content = "width=device-width, initial-scale=1";
      document.head.appendChild(m);
    }
    const parts2 = (m.content || "").split(",").map((x) => x.trim()).filter((x) => x && !/^maximum-scale\s*=/i.test(x));
    const want = parts2.concat("maximum-scale=1").join(", ");
    if (m.content !== want) {
      m.content = want;
      zoomGuard.applied++;
    }
    zoomGuard.content = want;
  }
  function startZoomGuard() {
    fixViewport();
    const mo = new MutationObserver(() => {
      if (!/maximum-scale\s*=\s*1(\D|$)/.test(document.querySelector('meta[name="viewport"]')?.getAttribute("content") || "")) fixViewport();
    });
    if (document.head) mo.observe(document.head, { childList: true, subtree: true, attributes: true, attributeFilter: ["content"] });
  }
  function startTouch() {
    startZoomGuard();
    document.addEventListener("touchstart", onStart, { capture: true, passive: true });
    document.addEventListener("touchmove", onMove, { capture: true, passive: false });
    document.addEventListener("touchend", onEnd, { capture: true, passive: true });
    document.addEventListener("touchcancel", cancelGesture, { capture: true, passive: true });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && phase !== "idle") forceCleanup();
    });
    window.addEventListener("scroll", onScroll, { passive: true });
    startSkin();
  }

  // src/split.ts
  var TAG = "kbd-split";
  var NO_UL3 = "#no_universal_links";
  var STAY_KEY = "kbd-claude.stay-single";
  var STABLE_MS = 400;
  var HELLO_MS = 8e3;
  var GRACE_MS = 1500;
  var PAIR_KEY = "kbd-claude.split-pair";
  var PAIR_TTL_MS = 30 * 60 * 1e3;
  var PANE_OLD_MS = 5e3;
  var MIN_W = 600;
  var Z4 = "2147483647";
  var SIDE = { a: "\u5DE6", b: "\u53F3" };
  var hasSplit = (s) => /[?&]kbd-split=/.test(s);
  function computeRole() {
    if (window === window.top) return hasSplit(location.search) ? "shell" : "normal";
    try {
      if (hasSplit(window.top.location.search) && /^kbd-pane-[ab]$/.test(window.name)) return "pane";
    } catch {
    }
    return "frame";
  }
  var role = computeRole();
  setLogRole(role === "pane" ? "pane-" + window.name.slice(-1) : role);
  var myId = () => role === "pane" ? window.name.slice(-1) : null;
  var OK_PATH = /^\/code(\/[A-Za-z0-9_\-./]*)?$/;
  var cleanPath = (p) => typeof p === "string" && OK_PATH.test(p) && !p.includes("..") ? p : "/code";
  var enc = (p) => encodeURIComponent(p).replace(/%2F/g, "/");
  var splitUrl = (a, b, f) => `/code?kbd-split=${enc(a)},${enc(b)}&f=${f}`;
  var isLandscape = () => matchMedia("(orientation: landscape)").matches && innerWidth >= MIN_W;
  var PHONE_MAX = 500;
  var isPhone = () => Math.min(screen.width, screen.height) < PHONE_MAX;
  var stayFlag = () => {
    try {
      return sessionStorage.getItem(STAY_KEY) === "1";
    } catch {
      return false;
    }
  };
  function setStay(on) {
    try {
      if (on) sessionStorage.setItem(STAY_KEY, "1");
      else sessionStorage.removeItem(STAY_KEY);
    } catch {
    }
  }
  function savePair() {
    try {
      sessionStorage.setItem(PAIR_KEY, JSON.stringify({ a: sh.path.a, b: sh.path.b, f: sh.active, at: Date.now() }));
    } catch {
    }
  }
  function clearPair() {
    try {
      sessionStorage.removeItem(PAIR_KEY);
    } catch {
    }
  }
  function savedPairFor(here) {
    try {
      const v = JSON.parse(sessionStorage.getItem(PAIR_KEY) || "null");
      if (!v || typeof v.at !== "number" || Date.now() - v.at > PAIR_TTL_MS || v.f !== "a" && v.f !== "b") return null;
      const a = cleanPath(v.a), b = cleanPath(v.b);
      return (v.f === "a" ? a : b) === here ? { a, b, f: v.f, at: v.at } : null;
    } catch {
      return null;
    }
  }
  function watchOrientation(onStable) {
    const mq = matchMedia("(orientation: landscape)");
    let t = 0, quietUntil = 0;
    const visible2 = () => document.visibilityState === "visible";
    const arm = (ms) => {
      clearTimeout(t);
      t = window.setTimeout(fire, ms);
    };
    const fire = () => {
      if (!visible2()) return;
      const wait = quietUntil - Date.now();
      if (wait > 0) {
        arm(wait + 20);
        return;
      }
      onStable(arm);
    };
    let lastIgnored = "";
    const changed2 = () => {
      if (visible2()) {
        arm(STABLE_MS);
        return;
      }
      clearTimeout(t);
      const f = viewFacts();
      if (f !== lastIgnored) {
        lastIgnored = f;
        slog("orientation change ignored (page hidden)", f);
      }
    };
    const back = () => {
      quietUntil = Date.now() + GRACE_MS;
      arm(GRACE_MS + 20);
    };
    mq.addEventListener?.("change", changed2);
    addEventListener("resize", changed2);
    document.addEventListener("visibilitychange", () => {
      if (visible2()) back();
      else clearTimeout(t);
    });
    addEventListener("pageshow", (e) => {
      if (e.persisted) back();
    });
    if (visible2()) arm(STABLE_MS);
  }
  var isMsg = (e) => e.origin === location.origin && !!e.data && e.data.kbd === TAG;
  var watchStart = 0;
  function trySplit(manual) {
    if (role !== "normal") return;
    if (!/^\/code(\/|$)/.test(location.pathname)) {
      if (manual) toast("/code \u306E\u30DA\u30FC\u30B8\u3067\u4F7F\u3048\u307E\u3059");
      return;
    }
    if (!manual && stayFlag()) return;
    if (manual && !isLandscape()) {
      toast("\u7AEF\u672B\u3092\u6A2A\u5411\u304D\u306B\u3057\u3066\u304F\u3060\u3055\u3044");
      return;
    }
    if (!manual && !composerEmpty()) {
      toast("\u4E0B\u66F8\u304D\u304C\u3042\u308B\u306E\u3067 2 \u753B\u9762\u306B\u3057\u307E\u305B\u3093\uFF08C-w v \u3067\u5207\u66FF\uFF09", 3200);
      return;
    }
    if (manual) setStay(false);
    const here = location.pathname;
    const saved = savedPairFor(here);
    if (saved) {
      slog("trySplit", `${manual ? "manual" : "auto"} reused=true a=${hp(saved.a)} b=${hp(saved.b)} f=${saved.f}`);
      location.replace(splitUrl(saved.a, saved.b, saved.f));
      return;
    }
    const cur = /^\/code\/session_/.test(here) ? here : null;
    const other = previousPath(cur) || "/code";
    const b = other === here ? "/code" : other;
    slog("trySplit", `${manual ? "manual" : "auto"} reused=false a=${hp(here)} b=${hp(b)} f=a`);
    location.replace(splitUrl(here, b, "a"));
  }
  function startSplitWatch() {
    if (role !== "normal" || !isPhone()) return;
    watchStart = Date.now();
    logLifecycle();
    watchOrientation(function again(rearm) {
      if (!isLandscape()) return;
      if (/^\/code(\/|$)/.test(location.pathname) && !composer() && Date.now() - watchStart < 5e3) {
        rearm(300);
        return;
      }
      trySplit(false);
    });
  }
  var sh = {
    active: "a",
    path: { a: "/code", b: "/code" },
    hello: { a: false, b: false },
    noHello: [],
    frames: {},
    bannerPre: 0,
    // banner metas removed before window.stop() (Safari reads the meta when loading stops)
    stopped: false
  };
  var shellState = () => ({ active: sh.active, hello: { ...sh.hello }, noHello: sh.noHello.slice(), info: shellInfo() });
  var rootEl = null;
  var orientType = () => {
    try {
      return screen.orientation?.type || "";
    } catch {
      return "";
    }
  };
  function islandSide() {
    const t = orientType();
    return t === "landscape-primary" ? "left" : t === "landscape-secondary" ? "right" : "";
  }
  function fitSafeArea() {
    if (!rootEl) return;
    const side = islandSide();
    const full = (s) => `env(safe-area-inset-${s})`;
    const part = (s) => `calc(env(safe-area-inset-${s}) / 3)`;
    rootEl.style.paddingLeft = side === "right" ? part("left") : full("left");
    rootEl.style.paddingRight = side === "left" ? part("right") : full("right");
    rootEl.dataset.island = side || "unknown";
  }
  function shellInfo() {
    const r = rootEl ? getComputedStyle(rootEl) : null;
    return `banner removed before stop=${sh.bannerPre} stopped=${sh.stopped} orientation=${orientType() || "-"} island=${islandSide() || "?"} pad L/R=${r ? `${r.paddingLeft}/${r.paddingRight}` : "-"} inner=${innerWidth}x${innerHeight}`;
  }
  var idOf = (w) => w && sh.frames.a?.contentWindow === w ? "a" : w && sh.frames.b?.contentWindow === w ? "b" : null;
  function mirror() {
    try {
      history.replaceState(null, "", splitUrl(sh.path.a, sh.path.b, sh.active));
    } catch {
    }
  }
  function post(id, type, settle) {
    sh.frames[id]?.contentWindow?.postMessage({ kbd: TAG, type, settle, state: shellState() }, location.origin);
  }
  function sync(settleId) {
    for (const id of ["a", "b"]) post(id, id === sh.active ? "focus" : "blurred", id === settleId);
  }
  function activate(id) {
    sh.active = id;
    try {
      sh.frames[id]?.contentWindow?.focus();
    } catch {
    }
    sync(id);
    mirror();
  }
  function leave2(sticky, reason) {
    if (sticky) {
      setStay(true);
      clearPair();
    } else savePair();
    slog("leave", `reason=${reason} ${viewFacts()} a=${hp(sh.path.a)} b=${hp(sh.path.b)} f=${sh.active}`);
    location.replace(sh.path[sh.active] + NO_UL3);
  }
  function onShellMessage(e) {
    if (!isMsg(e)) return;
    const id = idOf(e.source);
    if (!id) return;
    const d = e.data;
    switch (d.type) {
      case "hello":
        sh.hello[id] = true;
        sh.noHello = sh.noHello.filter((x) => x !== id);
        if (d.path) {
          const np = cleanPath(d.path);
          if (np !== sh.path[id]) slog("hello", `pane-${id} path differs from the shell's: ${hp(sh.path[id])} -> ${hp(np)}`);
          sh.path[id] = np;
        }
        if (id === sh.active) {
          try {
            sh.frames[id]?.contentWindow?.focus();
          } catch {
          }
        }
        sync();
        mirror();
        break;
      case "path":
        sh.path[id] = cleanPath(d.path);
        mirror();
        break;
      case "active":
        if (sh.active !== id) {
          sh.active = id;
          sync();
          mirror();
        }
        break;
      case "pane":
        if (d.dir === "left" || d.dir === "right") activate(d.dir === "left" ? "a" : "b");
        else if (d.dir === "other") activate(sh.active === "a" ? "b" : "a");
        break;
      case "only":
        leave2(true, "C-w o");
        break;
    }
  }
  function startShell() {
    const q = new URLSearchParams(location.search);
    const [pa, pb] = (q.get("kbd-split") || "").split(",");
    sh.path = { a: cleanPath(pa), b: cleanPath(pb) };
    sh.active = q.get("f") === "b" ? "b" : "a";
    let body;
    if (document.readyState === "loading") {
      sh.bannerPre = sweep(document);
      try {
        window.stop();
        sh.stopped = true;
      } catch {
      }
      const html = document.documentElement || document.appendChild(document.createElement("html"));
      const head = document.createElement("head");
      body = document.createElement("body");
      html.replaceChildren(head, body);
      const vp = document.createElement("meta");
      vp.name = "viewport";
      vp.content = "width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover";
      head.appendChild(vp);
      document.title = "kbd-claude";
      body.style.cssText = "margin:0;background:#000;overflow:hidden";
    } else {
      body = document.body;
      for (const c of Array.from(body.children)) c.style.display = "none";
    }
    killAppBanner(false);
    startZoomGuard();
    const root = mk("div", `position:fixed;inset:0;z-index:${Z4};display:flex;background:#000`);
    const frameEl2 = (id) => {
      const f = mk("iframe", "flex:1 1 0;min-width:0;height:100%;border:0;background:#fff");
      f.name = `kbd-pane-${id}`;
      f.setAttribute("allow", "clipboard-write; clipboard-read");
      f.src = sh.path[id] + NO_UL3;
      sh.frames[id] = f;
      return f;
    };
    root.append(frameEl2("a"), mk("div", "flex:none;width:1px;background:#444"), frameEl2("b"));
    body.appendChild(root);
    rootEl = root;
    root.setAttribute("data-kbd-shell", "");
    fitSafeArea();
    try {
      screen.orientation?.addEventListener("change", fitSafeArea);
    } catch {
    }
    addEventListener("resize", fitSafeArea);
    window.addEventListener("message", onShellMessage);
    logLifecycle();
    watchOrientation(() => {
      if (!isLandscape()) leave2(false, "portrait");
    });
    if (navType() === "reload") autoSplitDump("the shell was reloaded");
    setTimeout(() => {
      for (const id of ["a", "b"]) if (!sh.hello[id]) sh.noHello.push(id);
      if (!sh.noHello.length) return;
      toast(`${sh.noHello.map((i) => SIDE[i]).join("\u3068")}\u306E\u753B\u9762\u306B\u30B9\u30AF\u30EA\u30D7\u30C8\u304C\u5165\u3063\u3066\u3044\u307E\u305B\u3093`, 5e3);
    }, HELLO_MS);
  }
  var pane = { active: null, shell: null, lastPath: "" };
  var paneInactive2 = () => role === "pane" && pane.active === false;
  function toShell(type, extra = {}) {
    if (role !== "pane") return;
    try {
      parent.postMessage({ kbd: TAG, type, ...extra }, location.origin);
    } catch {
    }
  }
  function setActive(v) {
    pane.active = v;
    setPaneInactive(!v);
    if (document.body) refreshChip();
  }
  function claim() {
    if (pane.active === true) return;
    setActive(true);
    toShell("active");
  }
  function notifyPath() {
    if (role !== "pane" || location.pathname === pane.lastPath) return;
    pane.lastPath = location.pathname;
    toShell("path", { path: location.pathname });
  }
  function startPane() {
    let age = -1;
    try {
      age = Math.round(Date.now() - parent.performance.timeOrigin);
    } catch {
    }
    if (age > PANE_OLD_MS) {
      slog("pane-reload", `the iframe loaded while its shell is ${Math.round(age / 1e3)}s old nav=${navType()}`);
      if (navType() === "reload" || navType() === "back_forward") autoSplitDump(`pane ${window.name.slice(-1)} reloaded by itself (nav=${navType()}, shell age ${Math.round(age / 1e3)}s)`);
    }
    addEventListener("message", (e) => {
      if (e.source !== parent || !isMsg(e)) return;
      const d = e.data;
      if (d.state) pane.shell = d.state;
      if (d.type === "focus") {
        setActive(true);
        if (d.settle) {
          settleMode();
          refreshChip();
        }
      } else if (d.type === "blurred") setActive(false);
    });
    for (const type of ["pointerdown", "touchstart", "keydown"]) addEventListener(type, (e) => {
      if (e.isTrusted) claim();
    }, true);
    addEventListener("focus", claim);
    pane.lastPath = location.pathname;
    toShell("hello", { path: location.pathname });
  }
  function logStart() {
    if (role === "normal" && !isPhone()) return;
    let extra = "";
    try {
      const q = new URLSearchParams((role === "shell" ? window : window.top).location.search);
      const [pa, pb] = (q.get("kbd-split") || "").split(",");
      if (pa) extra = ` shell a=${hp(cleanPath(pa))} b=${hp(cleanPath(pb))} f=${q.get("f") || "-"}`;
    } catch {
    }
    slog("start", `nav=${navType()} path=${hp(location.pathname)}${extra}`);
  }
  function autoSplitDump(why) {
    slog("reload-noticed", why);
  }
  function splitPane(dir, quiet = false) {
    if (role !== "pane") {
      if (!quiet) toast("2 \u753B\u9762\u3067\u306F\u3042\u308A\u307E\u305B\u3093");
      return false;
    }
    toShell("pane", { dir });
    return true;
  }
  function splitOnly() {
    if (role === "pane") {
      toShell("only");
      return;
    }
    if (role === "shell") return;
    setStay(true);
    toast(role === "normal" ? "1 \u753B\u9762\u306E\u307E\u307E\u306B\u3057\u307E\u3059\uFF08C-w v \u3067 2 \u753B\u9762\uFF09" : "2 \u753B\u9762\u3067\u306F\u3042\u308A\u307E\u305B\u3093");
  }
  function splitNow() {
    if (role === "pane") {
      toast("\u3059\u3067\u306B 2 \u753B\u9762\u3067\u3059");
      return;
    }
    trySplit(true);
  }
  function splitLine() {
    const focus = `hasFocus=${document.hasFocus()}`;
    if (role === "shell") {
      return `split: role=shell active=${sh.active} hello a=${sh.hello.a} b=${sh.hello.b} noHello=[${sh.noHello}] paths a=${hp(sh.path.a)} b=${hp(sh.path.b)} ${focus}; ${shellInfo()}`;
    }
    if (role === "pane") {
      const s = pane.shell;
      return `split: role=pane-${myId()} active=${pane.active} shell replied=${!!s}${s ? ` (active=${s.active} hello a=${s.hello.a} b=${s.hello.b} noHello=[${s.noHello}]; shell: ${s.info || "-"})` : ""} ${focus}`;
    }
    return `split: role=${role} landscape=${isLandscape()} stay-single=${stayFlag()} ${focus}`;
  }

  // src/dialog.ts
  function buttonDialog() {
    const pop = pagePopup();
    return pop && isButtonDialog(pop) && dialogButtons(pop).length ? pop : null;
  }
  var mark = (el) => {
    for (const m of document.querySelectorAll("[data-kbd-sel]")) if (m !== el) m.removeAttribute("data-kbd-sel");
    el?.setAttribute("data-kbd-sel", "");
  };
  function dialogChoice() {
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
        return k >= 0 ? k : pop.matches(FULLSCREEN_DIALOG) ? primaryIndex(its) : 0;
      },
      setCursor: (i) => {
        const el = items()[i];
        if (!el) return;
        mark(el);
        el.focus({ preventScroll: false });
      },
      onPick: (i) => {
        items()[i]?.click();
      },
      onEsc: () => {
      }
    };
  }
  var seen2 = null;
  function syncDialog() {
    const pop = buttonDialog();
    if (!pop || !pop.matches(FULLSCREEN_DIALOG)) {
      seen2 = null;
      return;
    }
    if (seen2 === pop) return;
    seen2 = pop;
    const its = dialogButtons(pop);
    const a = document.activeElement;
    if (a && its.some((x) => x === a || x.contains(a))) return;
    const el = its[primaryIndex(its)];
    if (el) {
      mark(el);
      el.focus();
    }
  }
  function fullscreenEsc(pop) {
    if (!pop.matches(FULLSCREEN_DIALOG)) return false;
    const its = dialogButtons(pop);
    const p = its[primaryIndex(its)];
    toast(p ? `\u5168\u753B\u9762\u306E\u6848\u5185\u3067\u3059\u3002Enter \u3067\u300C${buttonLabel(p)}\u300D` : "\u5168\u753B\u9762\u306E\u6848\u5185\u3067\u3059");
    return true;
  }
  var log = [];
  var t0 = 0;
  function note(s) {
    if (!t0) t0 = performance.now();
    log.push(`+${Math.round(performance.now() - t0)}ms ${s}`);
    if (log.length > 24) log.splice(0, log.length - 24);
  }
  function onEv(e) {
    const tgt = e.target instanceof Element ? e.target : null;
    const dlg = tgt?.closest(FULLSCREEN_DIALOG);
    if (!dlg) return;
    const btn = tgt.closest('button, a[href], [role="button"]');
    const label = btn ? buttonLabel(btn) : tgt.tagName.toLowerCase();
    let hit = "";
    const t = e.changedTouches?.[0] || (e instanceof MouseEvent ? e : null);
    if (t && e.type !== "click") {
      const top = document.elementFromPoint(t.clientX, t.clientY);
      hit = top === tgt || top && tgt.contains(top) || top && top.contains(tgt) ? " hit=self" : ` hit=${top ? top.tagName.toLowerCase() + (top.getAttribute("data-kbd") !== null ? "[data-kbd]" : "") : "none"}`;
    }
    const trusted = e.isTrusted ? "" : " synthetic";
    setTimeout(() => note(`${e.type} \xAB${label}\xBB${trusted}${hit}${e.defaultPrevented ? " PREVENTED" : ""}`), 0);
    if (e.type === "click" && btn) {
      setTimeout(() => {
        const still = !!document.querySelector(FULLSCREEN_DIALOG) && dlg.isConnected;
        note(`2s after click \xAB${label}\xBB: dialog ${still ? "STILL OPEN" : "closed"} path=${location.pathname.replace(/session_\w+/, "session_\u2026")}`);
      }, 2e3);
    }
  }
  function startDialogLog() {
    for (const type of ["touchstart", "touchend", "touchcancel", "pointerdown", "pointerup", "pointercancel", "mousedown", "click"]) {
      addEventListener(type, onEv, { capture: true, passive: true });
    }
  }
  function dialogLine() {
    return `dialog taps: ${log.length ? log.join(" | ") : "none"}`;
  }

  // src/dump.ts
  var MAX_LINES = 2500;
  var LINE_W = 220;
  var SKIP = /* @__PURE__ */ new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "LINK", "META", "BR"]);
  var LABELLED = "button,[role=button],[role=option],[role=menuitem],[role=menuitemradio],[role=menuitemcheckbox],[role=radio],[role=checkbox],[role=tab],[role=switch],label,summary,legend,h1,h2,h3,h4,[role=heading]";
  var KEEP_ATTR = /^(role|aria-.*|data-.*|type|name|title|placeholder|contenteditable|tabindex|disabled|open|href|for|inputmode|translate|dir)$/;
  var DROP_ATTR = /^data-(analytics|telemetry|track|hydrated|ga|gtm|sentry)/;
  var cut = (s, n) => s.length > n ? s.slice(0, n) + "\u2026" : s;
  var red = (s) => s.replace(/session_[A-Za-z0-9]{6,}/g, "session_\u2026").replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ":uuid").replace(/[A-Za-z0-9_-]{24,}/g, ":id");
  var squash = (s) => s.replace(/\s+/g, " ").trim();
  function sig(el) {
    let out = el.tagName.toLowerCase();
    if (el.id) out += "#" + cut(red(el.id), 30);
    for (const a of Array.from(el.attributes)) {
      if (!KEEP_ATTR.test(a.name) || DROP_ATTR.test(a.name)) continue;
      let v = a.value;
      if (a.name === "href") v = v.replace(/[?#].*$/, "");
      out += v ? `[${a.name}=${JSON.stringify(cut(red(v), 32))}]` : `[${a.name}]`;
    }
    const cls = typeof el.className === "string" ? squash(el.className) : el.getAttribute("class") || "";
    if (cls) out += "." + cut(cls.replace(/ /g, "."), 60);
    return out;
  }
  var directText = (el) => {
    let n = 0;
    for (const c of Array.from(el.childNodes)) if (c.nodeType === 3) n += squash(c.textContent || "").length;
    return n;
  };
  function textNote(el) {
    if (el.matches(LABELLED)) {
      const t = squash(el.textContent || "");
      return t ? ` \xAB${cut(red(t), 40)}\xBB` : "";
    }
    const n = directText(el);
    return n ? ` txt:${n}` : "";
  }
  var hidden = (el) => el.getClientRects().length === 0 && getComputedStyle(el).display !== "contents";
  var boring = (el) => (el.tagName === "DIV" || el.tagName === "SPAN") && !el.id && !Array.from(el.attributes).some((a) => a.name !== "class" && a.name !== "style") && el.children.length === 1 && directText(el) === 0;
  var shape = (el) => sig(el).replace(/\d+/g, "#");
  function rect(el) {
    const r = el.getBoundingClientRect();
    return `@${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`;
  }
  function tree(lines) {
    const walk = (el, depth) => {
      if (lines.length >= MAX_LINES) return;
      if (SKIP.has(el.tagName) || isOurs(el)) return;
      let prefix = "";
      while (boring(el)) {
        prefix += el.tagName.toLowerCase() + ">";
        el = el.children[0];
      }
      if (SKIP.has(el.tagName)) return;
      const pad = "  ".repeat(depth);
      if (el.tagName.toLowerCase() === "svg") {
        lines.push(cut(pad + prefix + sig(el), LINE_W));
        return;
      }
      if (hidden(el)) {
        lines.push(cut(`${pad}${prefix}(hidden) ${sig(el)} [${el.querySelectorAll("*").length} desc]`, LINE_W));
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
          lines.push(`${pad}  \u2026 \xD7${run - 2} more like the above`);
          i = j - 1;
        } else walk(kids[i], depth + 1);
      }
    };
    walk(document.body, 0);
    if (lines.length >= MAX_LINES) lines.push(`\u2026 truncated at ${MAX_LINES} lines`);
  }
  function dump(version) {
    const L2 = [];
    const ua = navigator.userAgent.match(/(iPhone|iPad|Macintosh|Android|Linux|Windows)[^;)]*/)?.[0] || "?";
    L2.push(`# kbd-claude dump (userscript ${version}) ${(/* @__PURE__ */ new Date()).toISOString()}`);
    L2.push(`path=${red(location.pathname)} viewport=${innerWidth}x${innerHeight} dpr=${devicePixelRatio} ua=${ua}`);
    L2.push(`focused: ${document.activeElement ? sig(document.activeElement) : "-"}`);
    L2.push(bannerLine(document.querySelectorAll(BANNER_META).length));
    L2.push(`url guard: hash=${location.hash || "(none)"}, added ${urlGuard.added}`);
    L2.push(touchLine());
    L2.push(splitLine());
    L2.push(usageLine());
    L2.push(dialogLine());
    const pop = pagePopup();
    L2.push(`page popup (keys go to the page while set): ${pop ? cut(sig(pop), 160) : "none"}`);
    const miss = selfCheck();
    L2.push(`self-check: ${fullscreenNote() || (miss.length ? "missing " + miss.join(", ") : "ok")}`);
    L2.push("", "split log:", ...splitLogLines().length ? splitLogLines().map((x) => "  " + x) : ["  (empty)"]);
    L2.push("", "## composer candidates");
    for (const el of document.querySelectorAll('textarea, input, [contenteditable], [role="textbox"]')) {
      if (isOurs(el)) continue;
      L2.push(`- ${cut(sig(el), 160)} ${rect(el)}${visible(el) ? "" : " (offscreen)"}`);
    }
    const c = composer();
    L2.push(`chosen composer: ${c ? cut(sig(c), 160) : "NONE"}`);
    L2.push("", "## scroll containers (largest visible first)");
    for (const s of scrollCandidates().slice(0, 12)) {
      L2.push(`- ${cut(sig(s.el), 160)} ${rect(s.el)} scroll=${Math.round(s.el.scrollTop)}/${s.el.scrollHeight - s.el.clientHeight}`);
    }
    L2.push(`chosen scroller: ${cut(sig(scroller()), 160)}`);
    L2.push("", "## dialogs / menus / landmarks");
    for (const el of document.querySelectorAll('[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[role="radiogroup"],[role="log"],[role="navigation"],[role="complementary"],[role="main"],main,nav,aside,form,dialog')) {
      if (isOurs(el)) continue;
      L2.push(`- ${cut(sig(el), 160)} ${rect(el)}${visible(el) ? "" : " (not visible)"}`);
    }
    L2.push("", "## buttons & clickables (visible, deduped)");
    const seen3 = /* @__PURE__ */ new Set();
    for (const el of document.querySelectorAll(`${LABELLED},a[href],[onclick],[tabindex="0"]`)) {
      if (isOurs(el) || !visible(el)) continue;
      const line = cut(sig(el), 150) + textNote(el);
      if (seen3.has(line)) continue;
      seen3.add(line);
      L2.push(`- ${line}`);
      if (seen3.size >= 250) {
        L2.push("\u2026 (more)");
        break;
      }
    }
    L2.push("", "## data-testid values");
    const ids = /* @__PURE__ */ new Map();
    for (const el of document.querySelectorAll("[data-testid]")) {
      const v = red(el.getAttribute("data-testid") || "");
      ids.set(v, (ids.get(v) || 0) + 1);
    }
    L2.push(ids.size ? Array.from(ids, ([k, n]) => n > 1 ? `${k}\xD7${n}` : k).join(", ") : "(none)");
    L2.push("", "## style probe", ...styleProbeLines());
    L2.push("", "## tree (body)");
    tree(L2);
    return L2.join("\n");
  }

  // src/keymap.ts
  var NOR = ["NOR"];
  var CHOICE = ["ASK", "LST"];
  var WIN = ["NOR", "ASK", "POP"];
  var TABLE = [
    { act: "down", modes: NOR, keys: ["j", "ArrowDown"], desc: "1 \u884C\u4E0B\u3078\uFF08\u6570\u5B57\u3067 N \u884C\u3002\u672B\u5C3E\u3067\u8CEA\u554F\u304C\u3042\u308C\u3070\u56DE\u7B54\u3078\uFF09" },
    { act: "up", modes: NOR, keys: ["k", "ArrowUp"], desc: "1 \u884C\u4E0A\u3078\uFF08\u6570\u5B57\u3067 N \u884C\uFF09" },
    { act: "halfDown", modes: NOR, keys: ["C-d"], desc: "\u534A\u753B\u9762\u4E0B\u3078" },
    { act: "halfUp", modes: NOR, keys: ["C-u"], desc: "\u534A\u753B\u9762\u4E0A\u3078" },
    { act: "pageDown", modes: NOR, keys: ["C-f"], desc: "1 \u753B\u9762\u4E0B\u3078" },
    { act: "pageUp", modes: NOR, keys: ["C-b"], desc: "1 \u753B\u9762\u4E0A\u3078" },
    { act: "top", modes: NOR, keys: ["g"], desc: "\u5148\u982D\u3078\uFF08N g: N \u756A\u76EE\u306E\u516C\u5F0F\u306E\u30D4\u30F3\u3092\u958B\u304F\uFF09" },
    { act: "bottom", modes: NOR, keys: ["G"], desc: "\u672B\u5C3E\u3078\uFF08\u8CEA\u554F\u304C\u3042\u308C\u3070\u56DE\u7B54\u3078\uFF09" },
    { act: "rowPrev", modes: NOR, keys: ["{"], desc: "\u524D\u306E\u30E1\u30C3\u30BB\u30FC\u30B8\u306E\u5148\u982D\u3078" },
    { act: "rowNext", modes: NOR, keys: ["}"], desc: "\u6B21\u306E\u30E1\u30C3\u30BB\u30FC\u30B8\u306E\u5148\u982D\u3078" },
    { act: "send", modes: [], ins: ["Enter"], keys: ["Enter"], desc: "Enter \u3067\u9001\u4FE1\uFF08Shift+Enter \u306F\u6539\u884C\uFF09" },
    { act: "focusComposer", modes: NOR, keys: ["i", "a", "o"], desc: "\u5165\u529B\u6B04\u3078\uFF08INS\uFF09" },
    { act: "newSession", modes: NOR, keys: ["e"], desc: "\u65B0\u3057\u3044\u30BB\u30C3\u30B7\u30E7\u30F3" },
    { act: "pinToggle", modes: NOR, keys: ["p"], desc: "\u4ECA\u306E\u30BB\u30C3\u30B7\u30E7\u30F3\u3092\u516C\u5F0F\u306E\u30D4\u30F3\u7559\u3081\uFF0F\u89E3\u9664" },
    { act: "pinUnpinNext", modes: NOR, keys: ["q"], desc: "\u516C\u5F0F\u306E\u30D4\u30F3\u3092\u5916\u3057\u3066\u6B21\u306E\u30D4\u30F3\u3078\uFF08\u7121\u3051\u308C\u3070\u65B0\u898F\uFF09" },
    { act: "pinPrev", modes: NOR, keys: ["h", "H", "C-S-Tab", "C-w W"], ins: ["C-S-Tab"], insEmpty: ["C-w W"], desc: "\u524D\u306E\u516C\u5F0F\u306E\u30D4\u30F3\u3078" },
    { act: "pinNext", modes: NOR, keys: ["l", "L", "C-Tab"], ins: ["C-Tab"], desc: "\u6B21\u306E\u516C\u5F0F\u306E\u30D4\u30F3\u3078" },
    { act: "paneOther", modes: WIN, keys: ["C-w C-w", "C-w w"], insEmpty: ["C-w C-w", "C-w w"], desc: "2 \u753B\u9762: \u3082\u3046\u7247\u65B9\u306E\u753B\u9762\u3078\uFF081 \u753B\u9762\u3067\u306F\u6B21\u306E\u516C\u5F0F\u306E\u30D4\u30F3\u3078\uFF09" },
    { act: "lastVisited", modes: WIN, keys: ["C-w p"], insEmpty: ["C-w p"], desc: "\u76F4\u524D\u306B\u898B\u3066\u3044\u305F\u30BB\u30C3\u30B7\u30E7\u30F3\u3078" },
    { act: "paneLeft", modes: WIN, keys: ["C-w h", "C-w ArrowLeft", "C-w C-h"], insEmpty: ["C-w h", "C-w ArrowLeft", "C-w C-h"], desc: "2 \u753B\u9762: \u5DE6\u306E\u753B\u9762\u3078\uFF08\u6A2A\u5411\u304D\uFF09" },
    { act: "paneRight", modes: WIN, keys: ["C-w l", "C-w ArrowRight", "C-w C-l"], insEmpty: ["C-w l", "C-w ArrowRight", "C-w C-l"], desc: "2 \u753B\u9762: \u53F3\u306E\u753B\u9762\u3078\uFF08\u6A2A\u5411\u304D\uFF09" },
    { act: "splitOnly", modes: WIN, keys: ["C-w o"], insEmpty: ["C-w o"], desc: "1 \u753B\u9762\u306B\u623B\u3059\uFF08\u3053\u306E\u30BF\u30D6\u3067\u306F\u81EA\u52D5\u3067 2 \u753B\u9762\u306B\u3057\u306A\u3044\uFF09" },
    { act: "splitNow", modes: WIN, keys: ["C-w v"], insEmpty: ["C-w v"], desc: "\u4ECA\u3059\u3050 2 \u753B\u9762\u306B\u3059\u308B\uFF08\u6A2A\u5411\u304D\u306E\u3068\u304D\u3002\u4E0B\u66F8\u304D\u304C\u3042\u3063\u3066\u3082\uFF09" },
    { act: "listSessions", modes: NOR, keys: ["s"], desc: "\u30BB\u30C3\u30B7\u30E7\u30F3\u4E00\u89A7\uFF08\u516C\u5F0F\u306E\u30D4\u30F3\u512A\u5148\uFF09" },
    { act: "listWaiting", modes: NOR, keys: ["r"], desc: "\u5165\u529B\u5F85\u3061\u306E\u30BB\u30C3\u30B7\u30E7\u30F3\u3078" },
    { act: "rewind", modes: NOR, keys: ["u"], desc: "\u753B\u9762\u4E2D\u592E\u306E\u30E6\u30FC\u30B6\u30FC\u767A\u8A00\u307E\u3067\u5DFB\u304D\u623B\u3057" },
    { act: "usage", modes: NOR, keys: ["m"], desc: "\u6B8B\u308A\u306E\u4F7F\u7528\u91CF\uFF085 \u6642\u9593\u30FB\u9031\u3054\u3068\u3001\u30EA\u30BB\u30C3\u30C8\u6642\u523B\u3064\u304D\uFF09" },
    { act: "toggleRow", modes: NOR, keys: ["z a"], desc: "\u753B\u9762\u4E2D\u592E\u306E\u30C4\u30FC\u30EB\u884C\u3092\u958B\u9589" },
    { act: "yank", modes: NOR, keys: ["y y"], desc: "\u753B\u9762\u4E2D\u592E\u306E\u30E1\u30C3\u30BB\u30FC\u30B8\u3092\u30B3\u30D4\u30FC" },
    { act: "c.next", modes: CHOICE, keys: ["j", "ArrowDown"], desc: "\u6B21\u306E\u9078\u629E\u80A2" },
    { act: "c.prev", modes: CHOICE, keys: ["k", "ArrowUp"], desc: "\u524D\u306E\u9078\u629E\u80A2\uFF08\u5148\u982D\u3067 k: \u8CEA\u554F\u304B\u3089\u96E2\u308C\u308B\uFF0F\u4E00\u89A7\u3067\u306F\u6B62\u307E\u308B\uFF09" },
    { act: "c.digit", modes: CHOICE, keys: ["1-9"], desc: "N \u756A\u76EE\u3092\u9078\u3076" },
    { act: "c.pick", modes: CHOICE, keys: ["Enter", "Space"], desc: "\u4ECA\u306E\u9078\u629E\u80A2\u3092\u9078\u3076" },
    { act: "c.first", modes: CHOICE, keys: ["g"], desc: "\u5148\u982D\u3078\uFF08\u8CEA\u554F\u3067\u306F\u96E2\u308C\u3066\u5148\u982D\u307E\u3067\u30B9\u30AF\u30ED\u30FC\u30EB\uFF09" },
    { act: "c.last", modes: CHOICE, keys: ["G"], desc: "\u6700\u5F8C\u306E\u9078\u629E\u80A2\u3078" },
    { act: "c.next", modes: ["POP"], keys: ["j", "ArrowDown", "Tab", "C-j"], desc: "\u516C\u5F0F\u306E\u30C0\u30A4\u30A2\u30ED\u30B0\uFF08\u30E1\u30CB\u30E5\u30FC\u4EE5\u5916\uFF09: \u6B21\u306E\u30DC\u30BF\u30F3\uFF08\u672B\u5C3E\u304B\u3089\u5148\u982D\u3078\u56DE\u308B\uFF09" },
    { act: "c.prev", modes: ["POP"], keys: ["k", "ArrowUp", "S-Tab", "C-k"], desc: "\u516C\u5F0F\u306E\u30C0\u30A4\u30A2\u30ED\u30B0: \u524D\u306E\u30DC\u30BF\u30F3\uFF08\u5148\u982D\u304B\u3089\u672B\u5C3E\u3078\u56DE\u308B\uFF09" },
    { act: "c.pick", modes: ["POP"], keys: ["Enter", "Space"], desc: "\u516C\u5F0F\u306E\u30C0\u30A4\u30A2\u30ED\u30B0: \u4ECA\u306E\u30DC\u30BF\u30F3\u3092\u62BC\u3059\uFF08\u5168\u753B\u9762\u306E\u6848\u5185\u306F\u300COpen\u300D\u7CFB\u306E\u30DC\u30BF\u30F3\u304B\u3089\u59CB\u307E\u308B\uFF09" },
    { act: "l.pin", modes: ["LST"], keys: ["p"], desc: "\u9078\u629E\u4E2D\u306E\u30BB\u30C3\u30B7\u30E7\u30F3\u3092\u516C\u5F0F\u306E\u30D4\u30F3\u7559\u3081\uFF0F\u89E3\u9664" },
    { act: "l.close", modes: ["LST"], keys: ["q"], desc: "\u4E00\u89A7\u3092\u9589\u3058\u308B" },
    { act: "l.filter", modes: ["LST"], keys: ["/"], desc: "\u7D5E\u308A\u8FBC\u307F\uFF08\u30BF\u30A4\u30C8\u30EB\u306E\u90E8\u5206\u4E00\u81F4\u3002\u524D\u65B9\u4E00\u81F4\u304C\u5148\u982D\u3002\u6570\u5B57\u30FBj/k\u30FBp \u306F\u7D5E\u308A\u8FBC\u307F\u5F8C\u306E\u884C\u306B\u52B9\u304F\uFF09" },
    { act: "t.down", modes: ["TXT"], keys: ["j", "ArrowDown"], desc: "3 \u884C\u4E0B\u3078" },
    { act: "t.up", modes: ["TXT"], keys: ["k", "ArrowUp"], desc: "3 \u884C\u4E0A\u3078" },
    { act: "t.halfDown", modes: ["TXT"], keys: ["C-d"], desc: "\u534A\u753B\u9762\u4E0B\u3078" },
    { act: "t.halfUp", modes: ["TXT"], keys: ["C-u"], desc: "\u534A\u753B\u9762\u4E0A\u3078" },
    { act: "t.pageDown", modes: ["TXT"], keys: ["C-f", "Space"], desc: "1 \u753B\u9762\u4E0B\u3078" },
    { act: "t.pageUp", modes: ["TXT"], keys: ["C-b", "S-Space"], desc: "1 \u753B\u9762\u4E0A\u3078" },
    { act: "t.top", modes: ["TXT"], keys: ["g"], desc: "\u5148\u982D\u3078" },
    { act: "t.bottom", modes: ["TXT"], keys: ["G"], desc: "\u672B\u5C3E\u3078" },
    { act: "t.left", modes: ["TXT"], keys: ["h", "ArrowLeft"], desc: "\u5DE6\u3078\uFF08\u30C0\u30F3\u30D7\u306E\u6A2A\u30B9\u30AF\u30ED\u30FC\u30EB\uFF09" },
    { act: "t.right", modes: ["TXT"], keys: ["l", "ArrowRight"], desc: "\u53F3\u3078\uFF08\u30C0\u30F3\u30D7\u306E\u6A2A\u30B9\u30AF\u30ED\u30FC\u30EB\uFF09" },
    { act: "t.copy", modes: ["TXT"], keys: ["y"], desc: "\u30B3\u30D4\u30FC\uFF08\u300C\u30B3\u30D4\u30FC\u300D\u30DC\u30BF\u30F3\u3068\u540C\u3058\uFF09" },
    { act: "t.close", modes: ["TXT"], keys: ["q"], desc: "\u9589\u3058\u308B" },
    { act: "dump", modes: [], always: true, keys: ["D"], desc: "\u753B\u9762\u306E\u9AA8\u7D44\u307F\u3092\u30C0\u30F3\u30D7\uFF08\u30AF\u30EA\u30C3\u30D7\u30DC\u30FC\u30C9\u306B\u30B3\u30D4\u30FC\u3057\u3066\u8868\u793A\uFF09" },
    { act: "help", modes: [], always: true, keys: ["K"], desc: "\u30AD\u30FC\u4E00\u89A7" }
  ];
  var ESC_HELP = [
    { modes: ["INS"], keys: "Esc / C-[ / Cmd+.", desc: "\u5165\u529B\u6B04\u304B\u3089\u51FA\u308B\uFF08\u4E0B\u66F8\u304D\u306F\u6B8B\u308B\u3002\u8CEA\u554F\u304C\u3042\u308C\u3070\u56DE\u7B54\u3078\uFF09" },
    { modes: ["NOR"], keys: "Esc / C-[ / Cmd+.", desc: "\u5B9F\u884C\u4E2D\u306A\u3089 2 \u56DE\u62BC\u3057\u3066\u505C\u6B62\uFF081 \u56DE\u76EE\u306F\u78BA\u8A8D\u306E\u307F\uFF09" },
    { modes: ["ASK"], keys: "Esc / C-[ / Cmd+.", desc: "\u8CEA\u554F\u304B\u3089\u96E2\u308C\u308B\uFF08\u5B9F\u884C\u306F\u6B62\u3081\u306A\u3044\uFF09" },
    { modes: ["LST"], keys: "Esc / C-[ / Cmd+.", desc: "\u7D5E\u308A\u8FBC\u307F\u6B04\u306B\u3044\u308C\u3070\u6B04\u3092\u51FA\u308B\uFF08\u7D5E\u308A\u8FBC\u307F\u306F\u6B8B\u308B\uFF09\u2192 \u7D5E\u308A\u8FBC\u307F\u3092\u89E3\u9664 \u2192 \u4E00\u89A7\u3092\u9589\u3058\u308B" },
    { modes: ["LST"], keys: "\u7D5E\u308A\u8FBC\u307F\u6B04: \u2193 \u2191 / C-n C-p / C-j C-k", desc: "\u7D5E\u308A\u8FBC\u307F\u6B04\u306B\u30D5\u30A9\u30FC\u30AB\u30B9\u4E2D: \u7D5E\u308A\u8FBC\u3093\u3060\u884C\u306E\u30AB\u30FC\u30BD\u30EB\u79FB\u52D5\uFF08j/k \u306A\u3069\u306E\u6587\u5B57\u306F\u6B04\u306B\u5165\u308B\uFF09" },
    { modes: ["LST"], keys: "\u7D5E\u308A\u8FBC\u307F\u6B04: Enter", desc: "\u30AB\u30FC\u30BD\u30EB\u306E\u884C\u3092\u958B\u304F\uFF08\u65E2\u5B9A\u306F\u6700\u521D\u306E\u4E00\u81F4\u3002\u4E00\u81F4\u306A\u3057\u306A\u3089\u4F55\u3082\u3057\u306A\u3044\uFF09" },
    { modes: ["LST"], keys: "\u7D5E\u308A\u8FBC\u307F\u6B04: Backspace", desc: "\u6B04\u304C\u7A7A\u306E\u3068\u304D\u3001\u6B04\u3092\u51FA\u308B" },
    { modes: ["TXT"], keys: "Esc / C-[ / Cmd+.", desc: "\u9589\u3058\u308B" },
    { modes: ["POP"], keys: "Esc / C-[ / Cmd+.", desc: "\u516C\u5F0F\u306E\u30E1\u30CB\u30E5\u30FC\u3084\u30C0\u30A4\u30A2\u30ED\u30B0\u3092\u9589\u3058\u308B\uFF08\u30B5\u30A4\u30C9\u30D0\u30FC\u306F\u9589\u3058\u308B\u30DC\u30BF\u30F3\u3002\u5168\u753B\u9762\u306E\u6848\u5185\u306F\u9589\u3058\u3089\u308C\u305A\u3001\u30D2\u30F3\u30C8\u3092\u51FA\u3059\uFF09" }
  ];
  var parts = (spec) => spec.split(" ");
  function keysFor(b, mode2, insEmpty) {
    if (mode2 === "INS") return [...b.ins || [], ...insEmpty ? b.insEmpty || [] : []];
    if (b.always) return b.keys;
    return b.modes.includes(mode2) ? b.keys : [];
  }
  var same = (spec, tok) => spec === "1-9" ? /^[1-9]$/.test(tok) : spec === tok;
  var CTRL_NAV = { "C-h": "h", "C-j": "j", "C-k": "k", "C-l": "l" };
  var ARROW_OF = { h: "ArrowLeft", j: "ArrowDown", k: "ArrowUp", l: "ArrowRight" };
  function lookup(mode2, toks, insEmpty = false) {
    if (toks.length === 1 && CTRL_NAV[toks[0]] && mode2 !== "INS" && mode2 !== "POP") toks = [CTRL_NAV[toks[0]]];
    let prefix = false;
    for (const b of TABLE) {
      for (const spec of keysFor(b, mode2, insEmpty)) {
        const p = parts(spec);
        if (p.length < toks.length || !toks.every((t, i) => same(p[i], t))) continue;
        if (p.length === toks.length) return { bind: b };
        prefix = true;
      }
    }
    return prefix ? "prefix" : null;
  }
  function keyName(e) {
    if (e.metaKey || e.altKey) return null;
    if (e.key === "Control" || e.key === "Shift" || e.key === "Alt" || e.key === "Meta") return null;
    const k = e.key === " " ? "Space" : e.key;
    if (e.ctrlKey) return "C-" + (e.shiftKey && k.length > 1 ? "S-" : "") + (k.length === 1 ? k.toLowerCase() : k);
    return e.shiftKey && k.length > 1 ? "S-" + k : k;
  }
  var MODE_TITLE = {
    INS: "[INS] \u5165\u529B\u6B04\u306B\u30D5\u30A9\u30FC\u30AB\u30B9\uFF08\u307B\u307C\u5168\u90E8\u306E\u30AD\u30FC\u306F\u516C\u5F0F\u753B\u9762\u3078\uFF09",
    NOR: "[NOR] \u6570\u5B57 N \u3092\u5148\u306B\u6253\u3064\u3068\u56DE\u6570\u6307\u5B9A",
    ASK: "[ASK] \u516C\u5F0F\u306E\u8CEA\u554F\u30AB\u30FC\u30C9",
    LST: "[LST] \u30BB\u30C3\u30B7\u30E7\u30F3\u4E00\u89A7",
    TXT: "[TXT] \u30D8\u30EB\u30D7\uFF0F\u30C0\u30F3\u30D7\u306E\u6587\u5B57\u8868\u793A\uFF08\u6307\u3067\u3082\u30B9\u30AF\u30ED\u30FC\u30EB\u3067\u304D\u307E\u3059\uFF09",
    POP: "[POP] \u516C\u5F0F\u306E\u30E1\u30CB\u30E5\u30FC\uFF0F\u30C0\u30A4\u30A2\u30ED\u30B0\u304C\u958B\u3044\u3066\u3044\u308B\u9593"
  };
  function helpItems(version, selfMissing, selfNote = "") {
    const L2 = [
      { t: "text", text: `kbd-claude userscript ${version}` },
      { t: "text", text: `self-check: ${selfNote || (selfMissing.length ? "missing " + selfMissing.join(", ") : "ok")}` },
      { t: "gap" }
    ];
    const row = (keys, desc) => L2.push({ t: "row", keys, desc });
    for (const m of ["NOR", "INS", "ASK", "LST", "TXT", "POP"]) {
      L2.push({ t: "head", text: MODE_TITLE[m] });
      for (const b of TABLE) {
        if (b.always) continue;
        const keys = m === "INS" ? [...b.ins || [], ...b.insEmpty || []] : b.modes.includes(m) ? b.keys : [];
        if (keys.length) row(keys.join(" / ") + (m === "INS" && b.insEmpty && !b.ins ? " *" : ""), b.desc);
      }
      for (const x of ESC_HELP) if (x.modes.includes(m)) row(x.keys, x.desc);
      if (m === "INS") L2.push({ t: "text", text: "  \uFF08* \u306F\u5165\u529B\u6B04\u304C\u7A7A\u306E\u3068\u304D\u3060\u3051\uFF09" });
      L2.push({ t: "gap" });
    }
    L2.push({ t: "head", text: "[\u3069\u3053\u3067\u3082\uFF08INS \u4EE5\u5916\uFF09]" });
    for (const b of TABLE) if (b.always) row(b.keys.join(" / "), b.desc);
    row("C-h / C-j / C-k / C-l", "\u2190 \u2193 \u2191 \u2192 \u3068\u540C\u3058\uFF08NOR\u30FBASK\u30FBLST\u30FBTXT \u306F h/j/k/l \u3068\u540C\u3058\u3002\u5165\u529B\u6B04\u3067\u306F\u30AB\u30FC\u30BD\u30EB\u79FB\u52D5\u3001\u516C\u5F0F\u306E\u30E1\u30CB\u30E5\u30FC\u7B49\u306F\u77E2\u5370\u30AD\u30FC\uFF09");
    L2.push({ t: "gap" }, { t: "text", text: "  \u305D\u306E\u4ED6\u306E\u30AD\u30FC\u306F\u516C\u5F0F\u753B\u9762\u306B\u305D\u306E\u307E\u307E\u6E21\u3057\u307E\u3059\u3002" });
    return L2;
  }
  function helpText(version, selfMissing, selfNote = "") {
    return helpItems(version, selfMissing, selfNote).map((x) => x.t === "row" ? `  ${x.keys.padEnd(22)} ${x.desc}` : x.t === "gap" ? "" : x.text).join("\n");
  }

  // src/lists.ts
  var GLYPH = { waiting: "?", running: "\u2026", unread: "\u2022", error: "!", "": "" };
  var L = null;
  var toItem = (l) => ({ path: l.path, title: l.title, status: l.status, current: l.current, pinned: isPinned(l.path) });
  function allItems() {
    const links = sessionLinks();
    const by = new Map(links.map((l) => [l.path, l]));
    const out = pinnedLinks().map((p) => toItem(by.get(p.path) || p));
    const have = new Set(out.map((i) => i.path));
    const rest = links.filter((l) => !have.has(l.path)).map(toItem);
    return out.concat(sortByActivity(rest, loadActivity()));
  }
  function waitingItems() {
    const here = currentSessionPath();
    const out = /* @__PURE__ */ new Map();
    for (const l of sessionLinks()) if (l.status === "waiting" && l.path !== here) out.set(l.path, toItem(l));
    for (const l of waitingFromHome()) if (l.path !== here && !out.has(l.path)) out.set(l.path, toItem(l));
    return Array.from(out.values());
  }
  function filterItems(all, q) {
    const t = q.trim().toLowerCase();
    if (!t) return all;
    const hit = all.filter((i) => i.title.toLowerCase().includes(t));
    return hit.filter((i) => i.title.toLowerCase().startsWith(t)).concat(hit.filter((i) => !i.title.toLowerCase().startsWith(t)));
  }
  function refilter(keep) {
    if (!L) return;
    L.items = filterItems(L.all, L.q);
    const k = keep ? L.items.findIndex((x) => x.path === keep) : -1;
    L.cur = k >= 0 ? k : 0;
  }
  function paint() {
    if (!L) return;
    const { items, cur, box } = L;
    box.textContent = "";
    if (!items.length) box.appendChild(mk("div", "padding:16px;text-align:center;color:#999;font:14px -apple-system,system-ui,sans-serif", "\u4E00\u81F4\u306A\u3057"));
    items.forEach((it, i) => {
      const row = mk("div", `display:flex;gap:8px;align-items:center;padding:12px 10px;border-bottom:1px solid #2a2a2c;font:15px -apple-system,system-ui,sans-serif;${i === cur ? "background:#2d4a86;color:#fff" : "color:#ddd"}`);
      row.setAttribute("data-kbd-row", String(i));
      if (i === cur) row.setAttribute("aria-current", "true");
      const cell = (css2, text) => row.appendChild(mk("span", css2, text));
      cell("width:1.2em;text-align:right;opacity:.7;flex:none", i < 9 ? String(i + 1) : "");
      cell("width:1em;flex:none;color:#f5c542", it.pinned ? "\u2605" : "");
      cell("width:1em;flex:none;font-weight:700;color:#7fd1ff", GLYPH[it.status]);
      cell("flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap", it.title);
      cell("flex:none;font-size:11px;opacity:.8", it.current ? "\u73FE\u5728" : "");
      row.addEventListener("click", () => {
        if (L) {
          L.cur = i;
          paint();
          cfg.onPick(i);
        }
      });
      box.appendChild(row);
    });
    box.children[cur]?.scrollIntoView({ block: "nearest" });
  }
  var cfg = {
    size: () => L ? L.items.length : 0,
    cursor: () => L ? L.cur : 0,
    setCursor: (i) => {
      if (L) {
        L.cur = i;
        paint();
      }
    },
    onPick: (i) => {
      const it = L?.items[i];
      if (!it) return;
      closeSheet();
      openSession(it.path);
    },
    onEsc: () => {
      if (!L) return;
      if (filterFocused()) leaveFilter();
      else if (L.q) clearFilter();
      else closeSheet();
    }
  };
  var filterFocused = () => !!L && document.activeElement === L.input;
  var filterEmpty = () => !L || !L.input.value;
  var filterInput = () => L ? L.input : null;
  function openFilter() {
    if (!L) return;
    L.bar.style.display = "flex";
    L.input.focus();
    L.input.setSelectionRange(L.input.value.length, L.input.value.length);
  }
  function leaveFilter() {
    if (!L) return;
    L.input.blur();
    if (!L.q) L.bar.style.display = "none";
  }
  function clearFilter() {
    if (!L) return;
    const path2 = L.items[L.cur]?.path;
    L.q = "";
    L.input.value = "";
    L.bar.style.display = "none";
    refilter(path2);
    paint();
  }
  var listChoice = () => L ? cfg : null;
  function openList(kind2, items) {
    if (!items.length) {
      toast(kind2 === "r" ? "\u5165\u529B\u5F85\u3061\u306A\u3057" : "\u30BB\u30C3\u30B7\u30E7\u30F3\u304C\u3042\u308A\u307E\u305B\u3093");
      return;
    }
    const root = backdrop();
    const panel = mk("div", "flex:1;display:flex;flex-direction:column;background:#1c1c1e;color:#eee;border-radius:10px;overflow:hidden");
    panel.appendChild(mk("div", "padding:10px;font:600 13px system-ui;border-bottom:1px solid #333", kind2 === "r" ? "\u5165\u529B\u5F85\u3061\uFF08j/k 1-9 Enter, / \u7D5E\u308A\u8FBC\u307F, Esc \u3067\u9589\u3058\u308B\uFF09" : "\u30BB\u30C3\u30B7\u30E7\u30F3\uFF08\u65B0\u3057\u304F\u52D5\u3044\u305F\u9806\u3002j/k 1-9 Enter, / \u7D5E\u308A\u8FBC\u307F, p \u30D4\u30F3, Esc \u3067\u9589\u3058\u308B\uFF09"));
    const bar = mk("div", "display:none;align-items:center;gap:6px;padding:6px 10px;border-bottom:1px solid #333;background:#232326");
    bar.appendChild(mk("span", "font:600 16px ui-monospace,Menlo,monospace;color:#9cf", "/"));
    const input = mk("input", "flex:1;min-width:0;border:0;outline:0;background:transparent;color:#fff;font:16px -apple-system,system-ui,sans-serif;padding:4px 0");
    input.type = "text";
    input.setAttribute("autocomplete", "off");
    input.setAttribute("autocapitalize", "none");
    input.setAttribute("autocorrect", "off");
    input.setAttribute("spellcheck", "false");
    input.setAttribute("enterkeyhint", "go");
    input.setAttribute("aria-label", "\u7D5E\u308A\u8FBC\u307F");
    input.setAttribute("data-kbd-filter", "");
    bar.appendChild(input);
    panel.appendChild(bar);
    const box = mk("div", "flex:1;overflow-y:auto");
    panel.appendChild(box);
    root.appendChild(panel);
    let cur = items.findIndex((i) => i.current);
    if (cur < 0) cur = 0;
    openOverlay(root, "list", () => {
      L = null;
    });
    lastRefresh = Date.now();
    L = { kind: kind2, all: items, items, q: "", cur, box, bar, input };
    input.addEventListener("input", () => {
      if (L) {
        L.q = input.value;
        refilter();
        paint();
      }
    });
    paint();
  }
  var REFRESH_MS = 500;
  var lastRefresh = 0;
  var refreshTimer = 0;
  function refreshOpenList() {
    if (!L) return;
    const wait = REFRESH_MS - (Date.now() - lastRefresh);
    if (wait > 0) {
      if (!refreshTimer) refreshTimer = window.setTimeout(() => {
        refreshTimer = 0;
        refreshOpenList();
      }, wait);
      return;
    }
    lastRefresh = Date.now();
    const list = L;
    const items = list.kind === "s" ? allItems() : waitingItems();
    if (!items.length) return;
    const sig2 = (a) => a.map((i) => `${i.path}|${i.title}|${i.status}|${i.current ? 1 : 0}|${i.pinned ? 1 : 0}`).join("\n");
    if (sig2(items) === sig2(list.all)) return;
    const path2 = list.items[list.cur]?.path;
    const was = list.cur;
    list.all = items;
    refilter(path2);
    if (!list.items.some((x) => x.path === path2)) list.cur = Math.min(Math.max(was, 0), Math.max(list.items.length - 1, 0));
    const keep = list.box.scrollTop;
    paint();
    list.box.scrollTop = keep;
    list.box.children[list.cur]?.scrollIntoView({ block: "nearest" });
  }
  async function togglePinSelected() {
    if (!L) return;
    const list = L;
    const it = list.items[list.cur];
    if (!it) return;
    const want = !isPinned(it.path);
    const ok = await setPinned(it.path, want);
    if (L !== list) return;
    if (ok) toast(want ? "\u30D4\u30F3\u7559\u3081" : "\u30D4\u30F3\u89E3\u9664");
    if (list.kind === "s") {
      list.all = allItems();
      const was = list.cur;
      refilter(it.path);
      if (!list.items.some((x) => x.path === it.path)) list.cur = Math.min(was, Math.max(list.items.length - 1, 0));
    } else it.pinned = isPinned(it.path);
    paint();
  }

  // src/actions.ts
  var VERSION = true ? "0.1.2612201522" : "dev";
  var LINE2 = 56;
  var frame2 = () => new Promise((r) => requestAnimationFrame(() => r()));
  var scrollGen = 0;
  async function goBottom() {
    const gen = ++scrollGen;
    const sc = scroller();
    let stable = 0;
    for (let i = 0; i < 12 && stable < 2 && gen === scrollGen; i++) {
      const h = sc.scrollHeight;
      sc.scrollTop = h;
      await frame2();
      if (gen !== scrollGen) return;
      stable = sc.scrollHeight === h && atBottom(sc) ? stable + 1 : 0;
    }
    if (card()) {
      askAway.clear();
      enterAsk();
    }
    refreshChip();
  }
  var mid = (sc) => {
    const r = sc.getBoundingClientRect();
    return r.top + r.height / 2;
  };
  var dist = (el, y) => {
    const r = el.getBoundingClientRect();
    return y >= r.top && y <= r.bottom ? 0 : Math.min(Math.abs(r.top - y), Math.abs(r.bottom - y));
  };
  var nearest = (els, y) => els.reduce((best, el) => !best || dist(el, y) < dist(best, y) ? el : best, null);
  function alignRow(dir) {
    const sc = scroller();
    const top = sc.getBoundingClientRect().top;
    const rs = allRows().map((r) => ({ r, d: r.getBoundingClientRect().top - top }));
    const t = dir > 0 ? rs.find((x) => x.d > 4) : [...rs].reverse().find((x) => x.d < -4);
    if (t) sc.scrollTop += t.d;
    else sc.scrollTop += dir * sc.clientHeight * 0.9;
  }
  function rewind() {
    const sc = scroller();
    const y = mid(sc);
    const us = userRows();
    let pick;
    for (const u of us) if (u.getBoundingClientRect().top <= y) pick = u;
    pick ||= us[0];
    const b = pick && rewindButton(pick);
    if (!b) {
      toast("\u5DFB\u304D\u623B\u3057\u30DC\u30BF\u30F3\u304C\u898B\u3064\u304B\u308A\u307E\u305B\u3093");
      return;
    }
    if (isDisabled(b)) {
      toast("\u5B9F\u884C\u4E2D\u306F\u5DFB\u304D\u623B\u305B\u307E\u305B\u3093");
      return;
    }
    b.click();
  }
  function yank() {
    const row = nearest(rows(), mid(scroller()));
    if (!row) {
      toast("\u30B3\u30D4\u30FC\u3067\u304D\u308B\u30E1\u30C3\u30BB\u30FC\u30B8\u304C\u3042\u308A\u307E\u305B\u3093");
      return;
    }
    const b = copyButton(row);
    if (b && !isDisabled(b)) {
      b.click();
      toast("\u30B3\u30D4\u30FC");
      return;
    }
    void copy(rowText(row)).then((ok) => toast(ok ? "\u30B3\u30D4\u30FC" : "\u30B3\u30D4\u30FC\u3067\u304D\u307E\u305B\u3093"));
  }
  function needInput() {
    const items = waitingItems();
    if (!items.length) {
      toast("\u5165\u529B\u5F85\u3061\u306A\u3057");
      return;
    }
    if (items.length === 1) {
      openSession(items[0].path);
      return;
    }
    openList("r", items);
  }
  function dumpNow() {
    const text = dump(VERSION);
    sheet("\u30C0\u30F3\u30D7", text, { copyNow: true });
  }
  async function pinToggle() {
    const p = currentSessionPath();
    if (!p) {
      toast("\u30BB\u30C3\u30B7\u30E7\u30F3\u3092\u958B\u3044\u3066\u304B\u3089 p");
      return;
    }
    await readyPins();
    const want = !isPinned(p);
    if (await setPinned(p, want)) toast(want ? "\u30D4\u30F3\u7559\u3081" : "\u30D4\u30F3\u89E3\u9664");
  }
  var COMPOSE_GRACE_MS = 80;
  var composeEnd = -Infinity;
  document.addEventListener("compositionend", () => {
    composeEnd = Date.now();
  }, true);
  function sendEnter(e) {
    if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return false;
    const c = composer();
    if (!c || document.activeElement !== c) return false;
    if (pagePopup()) return false;
    if (Date.now() - composeEnd < COMPOSE_GRACE_MS) return false;
    const b = sendButton();
    if (!b) return false;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!isDisabled(b)) {
      b.click();
      stamp(currentSessionPath());
    }
    return true;
  }
  var SCROLLY = ["down", "up", "halfDown", "halfUp", "pageDown", "pageUp", "top", "rowPrev", "rowNext"];
  var RAW = {
    down: ({ count }) => {
      const sc = scroller();
      if (atBottom(sc) && card()) {
        askAway.clear();
        enterAsk();
        return;
      }
      sc.scrollTop += LINE2 * count;
    },
    up: ({ count }) => {
      scroller().scrollTop -= LINE2 * count;
    },
    halfDown: () => {
      const s = scroller();
      s.scrollTop += s.clientHeight / 2;
    },
    halfUp: () => {
      const s = scroller();
      s.scrollTop -= s.clientHeight / 2;
    },
    pageDown: () => {
      const s = scroller();
      s.scrollTop += s.clientHeight * 0.9;
    },
    pageUp: () => {
      const s = scroller();
      s.scrollTop -= s.clientHeight * 0.9;
    },
    top: ({ count, hasCount }) => {
      if (hasCount) void pinOpen(count);
      else scroller().scrollTop = 0;
    },
    bottom: () => {
      void goBottom();
    },
    rowPrev: () => alignRow(-1),
    rowNext: () => alignRow(1),
    focusComposer: () => {
      if (!focusComposer()) toast("\u5165\u529B\u6B04\u304C\u898B\u3064\u304B\u308A\u307E\u305B\u3093");
    },
    newSession,
    pinToggle: () => {
      void pinToggle();
    },
    pinUnpinNext: () => {
      void unpinAndNext();
    },
    pinPrev: () => {
      void pinStep(-1);
    },
    pinNext: () => {
      void pinStep(1);
    },
    lastVisited,
    paneOther: () => {
      if (!splitPane("other", true)) void pinStep(1);
    },
    paneLeft: () => splitPane("left"),
    paneRight: () => splitPane("right"),
    splitOnly,
    splitNow,
    listSessions: () => {
      void readyPins().then(() => openList("s", allItems()));
    },
    listWaiting: needInput,
    rewind,
    usage: showUsageSheet,
    toggleRow: () => {
      const t = nearest(rowToggles(), mid(scroller()));
      if (t) t.click();
      else toast("\u958B\u9589\u3067\u304D\u308B\u884C\u304C\u3042\u308A\u307E\u305B\u3093");
    },
    yank,
    dump: dumpNow,
    help: () => sheet("\u30AD\u30FC\u4E00\u89A7", helpText(VERSION, selfState.missing, selfState.note), { items: helpItems(VERSION, selfState.missing, selfState.note) })
  };
  var ACTIONS = Object.fromEntries(
    Object.entries(RAW).map(([k, f]) => [k, SCROLLY.includes(k) ? (c) => {
      scrollGen++;
      f(c);
    } : f])
  );

  // src/choice.ts
  function choiceAct(c, act, digit = 0) {
    if (act === "esc") {
      c.onEsc();
      return;
    }
    const n = c.size();
    if (n <= 0) return;
    const i = Math.min(Math.max(c.cursor(), 0), n - 1);
    switch (act) {
      case "next":
        if (i < n - 1) c.setCursor(i + 1);
        else c.setCursor(c.wrap ? 0 : i);
        break;
      // stops at the last item (unless wrap)
      case "prev":
        if (i > 0) c.setCursor(i - 1);
        else if (c.wrap) c.setCursor(n - 1);
        else c.onTopEdge?.();
        break;
      case "pick":
        c.onPick(i);
        break;
      case "first":
        if (c.onG) c.onG();
        else c.setCursor(0);
        break;
      case "last":
        c.setCursor(n - 1);
        break;
      case "digit":
        if (digit >= 1 && digit <= n) c.onPick(digit - 1);
        break;
    }
  }

  // src/caret.ts
  function moveText(el, d) {
    const v = el.value;
    const s = el.selectionStart ?? v.length;
    const e = el.selectionEnd ?? s;
    const focus = el.selectionDirection === "backward" ? s : e;
    let pos = focus;
    if (d === "h") pos = s !== e ? s : Math.max(0, s - 1);
    else if (d === "l") pos = s !== e ? e : Math.min(v.length, e + 1);
    else if (el instanceof HTMLInputElement) pos = d === "k" ? 0 : v.length;
    else {
      const ls3 = v.lastIndexOf("\n", focus - 1) + 1;
      const col = focus - ls3;
      if (d === "k") {
        if (ls3 === 0) pos = 0;
        else {
          const ps = v.lastIndexOf("\n", ls3 - 2) + 1;
          pos = Math.min(ps + col, ls3 - 1);
        }
      } else {
        const nl = v.indexOf("\n", focus);
        if (nl < 0) pos = v.length;
        else {
          const ne = v.indexOf("\n", nl + 1);
          pos = Math.min(nl + 1 + col, ne < 0 ? v.length : ne);
        }
      }
    }
    el.setSelectionRange(pos, pos);
  }
  function moveRich(el, d) {
    const sel = getSelection();
    if (!sel) return;
    if (!sel.anchorNode || !el.contains(sel.anchorNode)) {
      sel.selectAllChildren(el);
      sel.collapseToEnd();
    }
    if (!sel.isCollapsed) {
      if (d === "h") {
        sel.collapseToStart();
        return;
      }
      if (d === "l") {
        sel.collapseToEnd();
        return;
      }
      sel.collapse(sel.focusNode, sel.focusOffset);
    }
    sel.modify?.("move", d === "h" || d === "k" ? "backward" : "forward", d === "h" || d === "l" ? "character" : "line");
  }
  function moveCaret(el, d) {
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      try {
        moveText(el, d);
      } catch {
      }
    } else if (el instanceof HTMLElement) moveRich(el, d);
  }
  function sendArrow(target, d) {
    const key = ARROW_OF[d];
    const code = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }[key];
    for (const type of ["keydown", "keyup"]) {
      target.dispatchEvent(new KeyboardEvent(type, { key, code: key, keyCode: code, which: code, bubbles: true, cancelable: true, composed: true }));
    }
  }

  // src/main.ts
  var stop = (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  var PREFIX_MS = 1e3;
  var STOP_ARM_MS = 1500;
  var pendKeys = [];
  var pendCount = "";
  var pendTimer = 0;
  var pendingAny = () => pendKeys.length > 0 || pendCount !== "";
  function clearPending() {
    pendKeys = [];
    pendCount = "";
    clearTimeout(pendTimer);
  }
  function armPending() {
    clearTimeout(pendTimer);
    pendTimer = window.setTimeout(clearPending, PREFIX_MS);
  }
  var stopArmedUntil = 0;
  var blurActive = () => {
    document.activeElement?.blur?.();
  };
  function sendEscape(target) {
    const t = target || document.body;
    for (const type of ["keydown", "keyup"]) {
      t.dispatchEvent(new KeyboardEvent(type, { key: "Escape", code: "Escape", keyCode: 27, bubbles: true, cancelable: true, composed: true }));
    }
  }
  function closePopup(e, pop, real) {
    if (fullscreenEsc(pop)) {
      stop(e);
      return;
    }
    if (isSidebar(pop)) {
      stop(e);
      sidebarClose()?.click();
      return;
    }
    if (real) return;
    stop(e);
    sendEscape(document.activeElement && document.activeElement !== document.body ? document.activeElement : null);
  }
  function handleEsc(e) {
    const real = !e.ctrlKey && !e.metaKey;
    const active = document.activeElement;
    if (sheetOpen()) {
      stop(e);
      const l = listChoice();
      if (l) choiceAct(l, "esc");
      else closeSheet();
      return;
    }
    if (isEditable(active)) {
      const pop2 = pagePopup();
      if (pop2) {
        closePopup(e, pop2, real);
        return;
      }
      stop(e);
      if (inCardEditable()) {
        backToCard();
        return;
      }
      blurActive();
      askAway.clear();
      if (card()) enterAsk();
      return;
    }
    const pop = pagePopup();
    if (pop) {
      closePopup(e, pop, real);
      return;
    }
    stop(e);
    if (mode() === "ASK") {
      const c = cardChoice();
      if (c) choiceAct(c, "esc");
      return;
    }
    if (pendingAny()) {
      clearPending();
      return;
    }
    if (isBusy() && !card()) {
      const now = Date.now();
      if (now < stopArmedUntil) {
        stopArmedUntil = 0;
        const b = stopButton();
        if (b) {
          b.click();
          toast("\u505C\u6B62");
        } else toast("\u505C\u6B62\u30DC\u30BF\u30F3\u304C\u898B\u3064\u304B\u308A\u307E\u305B\u3093");
      } else {
        stopArmedUntil = now + STOP_ARM_MS;
        toast("\u3082\u3046\u4E00\u5EA6 Esc \u3067\u505C\u6B62", STOP_ARM_MS);
      }
    }
  }
  function activeChoice() {
    const l = listChoice();
    if (l) return l;
    const m = mode();
    return m === "ASK" ? cardChoice() : m === "POP" ? dialogChoice() : null;
  }
  function runChoice(act, name) {
    if (act === "l.pin") {
      void togglePinSelected();
      return;
    }
    if (act === "l.close") {
      closeSheet();
      return;
    }
    if (act === "l.filter") {
      openFilter();
      return;
    }
    const c = activeChoice();
    if (!c) return;
    const map = { "c.next": "next", "c.prev": "prev", "c.pick": "pick", "c.first": "first", "c.last": "last", "c.digit": "digit" };
    choiceAct(c, map[act], /^[1-9]$/.test(name) ? Number(name) : 0);
  }
  function runText(act) {
    if (act === "t.close") {
      closeSheet();
      return;
    }
    if (act === "t.copy") {
      sheetCopy();
      return;
    }
    const el = sheetScroller();
    if (!el) return;
    const line = (parseFloat(getComputedStyle(el).lineHeight) || 16) * 3;
    const H = el.clientHeight;
    const max = el.scrollHeight - H;
    const to = (v) => {
      el.scrollTop = Math.max(0, Math.min(max, v));
    };
    const by = (d) => to(el.scrollTop + d);
    switch (act) {
      case "t.down":
        by(line);
        break;
      case "t.up":
        by(-line);
        break;
      case "t.halfDown":
        by(H / 2);
        break;
      case "t.halfUp":
        by(-H / 2);
        break;
      case "t.pageDown":
        by(H - line / 3);
        break;
      case "t.pageUp":
        by(-(H - line / 3));
        break;
      case "t.top":
        to(0);
        break;
      case "t.bottom":
        to(max);
        break;
      case "t.left":
        el.scrollLeft = Math.max(0, el.scrollLeft - el.clientWidth / 3);
        break;
      case "t.right":
        el.scrollLeft += el.clientWidth / 3;
        break;
    }
  }
  function guardOverlayTouch() {
    const h = (e) => {
      const t = e.target;
      if (t instanceof Element && isOurs(t)) e.stopImmediatePropagation();
    };
    for (const type of ["touchstart", "touchmove"]) window.addEventListener(type, h, { capture: true, passive: true });
  }
  var FILTER_NAV = { ArrowDown: "next", "C-j": "next", "C-n": "next", ArrowUp: "prev", "C-k": "prev", "C-p": "prev", Enter: "pick" };
  function filterKey(e) {
    e.stopImmediatePropagation();
    const name = keyName(e);
    if (!name || e.ctrlKey && e.shiftKey) return;
    const l = listChoice();
    const nav = FILTER_NAV[name];
    if (nav && l) {
      e.preventDefault();
      choiceAct(l, nav);
      return;
    }
    if (name === "Backspace" && filterEmpty()) {
      e.preventDefault();
      leaveFilter();
      return;
    }
    const input = filterInput();
    if ((name === "C-h" || name === "C-l") && input) {
      e.preventDefault();
      moveCaret(input, name === "C-h" ? "h" : "l");
    }
  }
  function onKey(e) {
    if (!e.isTrusted) return;
    if (e.isComposing || e.keyCode === 229) {
      if (filterFocused()) e.stopImmediatePropagation();
      return;
    }
    setTimeout(refreshChip, 40);
    if (isEsc(e)) {
      handleEsc(e);
      refreshChip();
      return;
    }
    if (filterFocused()) {
      filterKey(e);
      refreshChip();
      return;
    }
    const name = keyName(e);
    if (!name) return;
    const m = mode();
    const seqNext = pendKeys.length > 0;
    if (CTRL_NAV[name] && !seqNext && e.shiftKey) return;
    if (CTRL_NAV[name] && !seqNext && m !== "LST" && m !== "TXT") {
      const d = CTRL_NAV[name];
      const pop = m === "POP" || m === "INS" ? pagePopup() : null;
      const dlg = m === "POP" && (name === "C-j" || name === "C-k") ? dialogChoice() : null;
      if (dlg) {
        stop(e);
        choiceAct(dlg, name === "C-j" ? "next" : "prev");
        refreshChip();
        return;
      }
      if (pop) {
        stop(e);
        sendArrow(document.activeElement && document.activeElement !== document.body ? document.activeElement : pop, d);
        return;
      }
      if (m === "INS" && document.activeElement) {
        stop(e);
        moveCaret(document.activeElement, d);
        return;
      }
    }
    const insEmpty = m === "INS" && document.activeElement === composer() && composerEmpty();
    if (m === "NOR" && pendKeys.length === 0 && /^[0-9]$/.test(name) && (pendCount !== "" || name !== "0")) {
      stop(e);
      pendCount += name;
      armPending();
      return;
    }
    let r = lookup(m, [...pendKeys, name], insEmpty);
    if (!r && pendKeys.length) {
      pendKeys = [];
      r = lookup(m, [name], insEmpty);
    }
    if (r && r !== "prefix" && m === "POP" && r.bind.act.startsWith("c.") && !dialogChoice()) r = null;
    if (!r) {
      if (pendKeys.length === 0) pendCount = "";
      return;
    }
    if (r !== "prefix" && r.bind.act === "send") {
      clearPending();
      sendEnter(e);
      return;
    }
    stop(e);
    if (r === "prefix") {
      pendKeys = [...pendKeys, name];
      armPending();
      return;
    }
    const count = pendCount ? Math.min(Number(pendCount), 999) : 1;
    const hasCount = pendCount !== "";
    clearPending();
    const act = r.bind.act;
    if (act.startsWith("t.")) runText(act);
    else if (act.startsWith("c.") || act.startsWith("l.")) runChoice(act, name);
    else ACTIONS[act]?.({ count, hasCount });
    refreshChip();
  }
  var lastPath = "";
  var lastTitle = "";
  var tick2 = 0;
  function onChange2() {
    tick2 = 0;
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      notifyPath();
      selfState.missing = [];
      selfState.note = "";
      setTimeout(() => {
        selfState.missing = selfCheck();
        selfState.note = fullscreenNote();
        refreshChip();
      }, 3e3);
    }
    observeStatuses(sessionLinks());
    const title = location.pathname + "|" + document.title + "|" + sessionTitle();
    if (title !== lastTitle) {
      lastTitle = title;
      trackVisit();
    }
    refreshOpenList();
    syncCard();
    syncDialog();
    refreshChip();
  }
  var schedule = () => {
    if (!tick2) tick2 = window.setTimeout(onChange2, 120);
  };
  async function settleOnLoad() {
    if (!location.pathname.startsWith("/code")) return;
    const end = Date.now() + 5e3;
    while (Date.now() < end) {
      const a = document.activeElement;
      if (paneInactive2()) return;
      if (mode() !== "NOR" || a && a !== document.body) return;
      if (composer() || card()) {
        settleMode();
        refreshChip();
        return;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  function start() {
    injectStyle();
    document.addEventListener("focusin", refreshChip, true);
    document.addEventListener("focusout", () => setTimeout(refreshChip, 0), true);
    new MutationObserver((recs) => {
      if (recs.every((r) => r.target.closest?.("[data-kbd]"))) return;
      schedule();
    }).observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-side-sheet", "data-busy", "data-doc-empty", "aria-hidden", "data-closed", "data-open", "hidden", "open", "disabled"]
    });
    addEventListener("popstate", schedule);
    onChange2();
    refreshChip();
    toast(`kbd-claude ${VERSION}: K \u3067\u30AD\u30FC\u4E00\u89A7`, 1600);
    startTouch();
    startDialogLog();
    startUsage(() => {
      refreshChip();
      usageChanged();
    });
    void settleOnLoad();
    startSplitWatch();
  }
  if (!window.__kbdClaude) {
    window.__kbdClaude = true;
    logStart();
    if (role === "shell") {
      startShell();
    } else {
      window.addEventListener("keydown", onKey, true);
      guardOverlayTouch();
      guardUniversalLinks();
      killAppBanner(role !== "pane");
      if (role === "pane") startPane();
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
      else start();
    }
  }
})();
