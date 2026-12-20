# kbd-claude userscript — spec (claude.ai/code keyboard layer)

Target: iPhone (portrait, 390–430 px wide) Safari + hardware keyboard + the iOS "Userscripts" app.
The script adds Vim-style keys to the official claude.ai/code UI. It never re-implements the UI: it
finds the official element and clicks/focuses/scrolls it.

The page structure was analysed from structure-only dumps of the real pages (press `D`); `test/fixture-code.html` reproduces the session page and the open sidebar with neutral placeholder text.

## 0. Ground rules (maintainability policy — mandatory)

1. **All selectors live in `src/dom.ts`.** No other file may contain a CSS selector that
   targets the official page (our own `[data-kbd]` elements excepted). When claude.ai changes, only
   dom.ts changes.
2. **One key table.** `src/keymap.ts` holds a single table `mode × keys → action`. The `K`
   help sheet is generated from it. No key literal comparisons for bound keys outside the table /
   the key normaliser (Esc detection uses `isEsc` from `src/esc.ts`).
3. **One choice core.** `src/choice.ts` is the single implementation of "a vertical list of
   choices" (cursor, edge stop, top-edge exit, digit pick, Enter, g/G, Esc). The official question card
   (ASK) and our own list sheets (`s`, `r`) both drive it; they differ only by a config object
   (items, onPick, onTopEdge, onEsc, extra keys). Never write a second j/k list handler.
4. **One Esc path.** Real Escape, Ctrl+[ and Cmd+. go through the same `handleEsc(e)` and must produce
   the same resulting state in every context (only difference allowed: whether the *native* event is
   let through to the page vs a synthetic Escape is dispatched — the visible outcome must be equal).
5. Mode is **derived from the DOM**, not stored: INS = an editable has focus; ASK = focus is inside the
   official card and not in an editable; LST = our list sheet is open; TXT = our text sheet (help, dump) is open; POP = a page popup is open;
   NOR = otherwise. Only `askAway` (per session path) and the last-two-sessions history are stored by us; pins are claude.ai's own (the sidebar's Pinned section).
6. Handled keys always `preventDefault()` + `stopImmediatePropagation()`. Unhandled keys pass to the
   page untouched. Never act on synthetic events (`!e.isTrusted`) or IME composition
   (`e.isComposing || e.keyCode === 229`).
7. Register the keydown listener on `window`, capture phase, **at document-start** (top level of
   main.ts), so it runs before page listeners. UI (chip etc.) still starts at DOMContentLoaded.
8. Cheap observers: one MutationObserver on `document.body` with the callback coalesced to at most
   one run per animation frame / 120 ms. Use targeted `querySelector`s, never full-DOM walks per
   mutation.

## 1. dom.ts (selectors, verified against structure dumps of the real pages)

| Function | Rule |
|---|---|
| `composer()` | visible `[data-testid="code-prompt-input"]` or `[data-testid="chat-input"]` (chat pages such as /new); fallback = existing generic "lowest visible editable" (keeps non-/code pages working). Must ignore the hidden decoy `main[data-page] div#box[role=textbox]` and offscreen duplicates. |
| `composerEmpty()` | `composer()` has `data-doc-empty="true"` (or empty text for generic editables). |
| `scroller()` | visible `[data-transcript-list="shared"]`; fallback = current generic chooser, which must **exclude** anything inside `#frame-peek-popover` (sidebar) — the generic chooser wrongly picked the offscreen sidebar list on real pages. |
| `atBottom(sc)` | `scrollTop + clientHeight >= scrollHeight - 4`. |
| `isBusy()` | `[data-cds="ChatComposer"][data-busy="true"]` visible, or `[data-composer-stop] button[aria-label="Stop"]` exists. |
| `stopButton()` | visible `[data-composer-stop] button[aria-label="Stop"]`. |
| `card()` | the pending question/approval card: a rendered `[data-approval-card-root]` inside `[data-question-card-slot]` (AskUserQuestion, rendered in the transcript's assistant message) or `[data-inline-approval-slot]` (tail, permission cards). The "Suggested next actions" chip row is also a card root and is excluded (`isSuggestionRow`: that aria-label, or `next-step-chip` buttons without `button[data-cds-option]`/`[data-cds="AskUserQuestion"]`). Returns the outermost root of the last one in document order. Null if none. |
| `cardItems(card)` | `button[data-cds-option]` in **DOM order** (multi-question cards restart numbering); if none (future permission card), visible enabled `button`s inside the card not under `[aria-hidden="true"]`. Then, if present, the "other" `textarea[aria-label="Something else"]` (or any visible textarea in the card) as the last item. Disabled / `aria-disabled="true"` buttons are skipped. |
| `sidebar()` / `sidebarOpen()` | `#frame-peek-popover` (= `[data-testid="sidebar"]`); open iff `data-side-sheet="open"`. Always in the DOM; its session anchors exist even while shut. |
| `sidebarClose()` | `button[data-phone-sheet-close]` (aria-label "Close sidebar"). |
| `sessionLinks()` | `a[data-row-main-button][href^="/code/session_"]`, de-duplicated by href, DOM order. Each → `{path, title (span[data-plain-title] text, else link text), status, current (aria-current="page")}`. `status` from the row's `span[role="img"][aria-label]` ("Awaiting input" → `waiting`, "Running" → `running`, "Unread response" → `unread`, "Something went wrong" → `error`) or `[data-attention="waiting"|"unread"]` on the row; row = `closest('[data-row-key], li[data-row]')`. |
| `pinnedLinks()` | the official pins: session anchors inside `div[data-testid="sidebar-pinned"][data-pinned-list]` (rows `div[data-row-key="code:session_…"] > div > ul > li[data-row] > a[data-row-main-button]`), display order, same parsing as `sessionLinks()`. Anchors inside `[data-pinned-family]` (nested sessions under a pinned one) are **not** pins. |
| `pinnedHeadOf(path)` / `isPinnedOfficial(path)` | head of a nested session: `data-shifts-with="code:session_<HEAD>"` on its `[data-pinned-family]` (or `data-family-head`); membership test on `pinnedLinks()`. |
| `pinnedToggleIfCollapsed()` | the section's `h3 button[data-group-toggle]`, only while `aria-expanded="false"` and the section shows no session anchor. |
| `rowMenuButton(path, preferPinned)` | the row's `[data-row-controls] button[aria-label^="More options for "]` (Base UI menu trigger, opens on press-down; recents rows have the same one). Unpinning prefers the Pinned row. |
| `openMenu()` / `pinMenuItem(menu, which)` | the open `[role="menu"]` (closing ones excluded as in `pagePopup()`; may be offscreen while the sidebar is shut); the item among `[role^="menuitem"]` whose text or aria-label matches unpin `/^\s*(un-?pin\|remove from pinned)\b\|ピン(留め)?を?(外\|解除)/i` or pin `/^\s*pin\b\|ピン留め(する)?$/i`. **The labels were never captured: they are a guess** (hence the failure dump, §6). |
| `waitingFromHome()` | home start card `li[data-row-key^="waiting-session:"]` → path `/code/` + the `session_…` part of the key (extra source for `r`). |
| `newSessionLink()` | `a[data-new-row="page"][href="/code"]`. |
| `currentSessionPath()` | `location.pathname` if it matches `^/code/session_[A-Za-z0-9_-]+$`, else null. |
| `sessionTitle()` | `[data-perf-region="header"] h2[aria-label]` aria-label, else the current sidebar link title, else `document.title`. |
| `rows()` | visible `[data-testid="transcript-row"]` (virtualised: only nearby rows exist). |
| `userRows()` | rows with `[data-perf-row="human"]`. |
| `rewindButton(row)` | `button[aria-label^="Rewind"]` inside the row. |
| `copyButton(row)` | in the row: `[data-testid="user-message-copy"]`, `button[aria-label="Copy"]`, `button[aria-label^="Copy"]`; for the last assistant row also look in `[data-testid="transcript-tail-actions"]`. |
| `rowToggles()` | visible `button[data-cds-row-toggle]`. |
| `pagePopup()` | candidates `[data-cds-overlay], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]`; `#frame-peek-popover` counts only when open; drop anything that is ours, inside `[data-closed]` / `[data-ending-style]`, `[aria-hidden="true"]`, inside the hidden `main[data-page]`, zero-size or off-viewport; keep the existing rule that a `role=listbox` needs an expanded owner (`aria-controls`/`aria-owns` + `aria-expanded="true"`) — except when it is inside a `[data-cds-overlay]`. Return the element or null. |
| `selfCheck()` | on `/code/session_…` only: returns the list of missing parts among `composer`, `scroller` (the specific selector, not the fallback), `sidebar`, `sidebar trigger` (`button[data-testid="sidebar-compact-trigger"]`), `session links`. On `/code` home: `composer`, `sidebar`, `new session link`. Elsewhere: `[]`. |

Keep `visible()`, `isEditable()`, `isOurs()` and the dump helpers. `dump.ts` must use the new
`scroller()`/`composer()`/`pagePopup()` and add a line `self-check: ok` or `self-check: missing a, b`.

## 2. Modes, chip

Chip text = mode (`INS` / `NOR` / `ASK` / `LST` / `TXT` / `POP`) + `?` when `selfCheck()` is non-empty
(re-run ~3 s after load and on each path change) + the usage readout (§11). `data-mode` attribute
mirrors the mode (tests read it). While an official full-screen dialog (`FULLSCREEN_DIALOG` in dom.ts, e.g. the "quiet hours" screen) is open, `selfCheck()` returns nothing and the help / dump say `self-check: 公式の全画面表示中（<h1 title>）` instead of listing missing parts. Recompute on focusin/focusout, on key handling, and from the observer.

Mode frame: a full-screen `[data-kbd-frame]` overlay (`position:fixed; inset:0; pointer-events:none`) draws a
3 px inset frame (`box-shadow`) in the mode's colour, updated together with the chip. One palette (`MODE_BG`
in ui.ts) for both: INS green `#2e9e4f`, NOR blue `#3d6fe0`, ASK orange `#f08c00`, LST purple `#9b51e0`,
TXT teal `#13a3b5`, POP red `#d63b3b`. `data-frame-mode` mirrors the mode (tests read it).

Default mode is INSERT: on page load (once the composer exists, ≤ 5 s) and after every session switch
done by our keys, focus the composer — unless a card is pending (then ASK) or the user is in a popup.
(iOS may refuse a focus without a gesture on load; that is fine.)

## 3. Key table (NOR unless noted; `N` = optional count typed as digits 1-9 in NOR)

| Keys | Action |
|---|---|
| `j` `ArrowDown` / `k` `ArrowUp` | scroll transcript ±56 px × N. `j` when already at bottom and a card is pending → clear askAway, enter ASK. |
| `C-d` / `C-u` | half page down / up |
| `C-f` / `C-b` | 0.9 page down / up |
| `g` | top (no count). `Ng` → open official pin N (display order). |
| `G` | bottom (repeat over a few frames until `atBottom`, rows are virtualised); if a card is pending → clear askAway, enter ASK. |
| `{` / `}` | previous / next transcript row aligned to the scroller top |
| `i` `a` `o` | focus composer, caret at end (INS) |
| `e` | new session: click `newSessionLink()` (fallback `location.assign('/code#no_universal_links')`), wait ≤ 5 s for the home composer, focus it (INS) |
| `p` | pin / unpin the current session in claude.ai's own pins (§6; toast "ピン留め" / "ピン解除"; outside a session → toast; "処理中" while a previous `p` is running) |
| `q` | unpin current (if pinned) officially and open the pin that followed it (wrapping), or `/code` when no pins remain. The next pin is decided first; we move only if the unpin worked. |
| `h` `H` `C-S-Tab` `C-w W` / `l` `L` `C-Tab` | previous / next official pin (display order, wrapping; a nested child counts from its pinned head). Not on a pin → `l` = first pin, `h` = last pin. No pins → toast. |
| `C-w p` | last visited session (the session path before the current one); also in ASK and POP |
| `s` | our sessions list sheet (LST): official pins first, then the others by latest activity (§4, §6) |
| `r` | needs-input: waiting sessions (sidebar `waiting` + `waitingFromHome()`, de-duplicated, current session excluded). 0 → toast "入力待ちなし"; 1 → open it directly; more → list sheet of only those. |
| `m` | Remaining usage sheet (`showUsageSheet`): every item `name: N%` with its reset time, plus the "公式の表示" button. (`u` is Rewind, so the usage key is `m`.) |
| `u` | Rewind: the user row whose top is the last one at or above the scroller's vertical centre (else the first visible user row); click its `rewindButton`. Missing → toast; disabled (`disabled`/`aria-disabled`) → toast "実行中は巻き戻せません". |
| `z a` | toggle the row toggle nearest to the scroller centre |
| `y y` | click the copy button of the row nearest the centre; fallback: copy that row's message text via our `copy()`; toast "コピー" |
| `D` `K` | dump (copied and shown) / help — **always** (also in POP, ASK, LST) |
| `Esc` `C-[` `Cmd+.` | see §5 |

Prefix keys (`C-w`, `z`, `y`, count digits) time out after 1 s. In INS only: `Esc`/`C-[`/`Cmd+.`,
`C-Tab`/`C-S-Tab`, and `C-w …` **only when the composer is empty**; everything else goes to the page.
In POP: Esc handling, the always-keys, the window keys (below) and, **only on an official dialog with buttons** (`isButtonDialog()`: `role=dialog` / `alertdialog` or `FULLSCREEN_DIALOG`, not a menu, listbox or the sidebar), the button cursor:

| Key (POP, button dialog) | Action |
|---|---|
| `j` `ArrowDown` `Tab` `C-j` / `k` `ArrowUp` `S-Tab` `C-k` | next / previous button (wrapping at both ends). Items = `dialogButtons()`: visible, enabled `button`, `a[href]`, `[role=button]`. The cursor is a real `focus()` plus the `data-kbd-sel` outline. |
| `Enter` `Space` | click the button under the cursor. Not focused yet: on a `FULLSCREEN_DIALOG` that is the primary button (the first whose text matches /open/i, e.g. "Open Claude", else the first). `syncDialog()` (observer) also focuses and outlines it when the dialog appears. |

It is the shared choice core (`choice.ts`, new `wrap` flag) driven by `dialog.ts` (`dialogChoice()`), like the ASK card. In a menu or listbox these keys are not looked up at all (they go to the page; `C-hjkl` stay synthetic arrows). `Esc` on a `FULLSCREEN_DIALOG` cannot close it: toast 「全画面の案内です。Enter で「<primary label>」」, never passed to the page.
The window keys (`C-w h/l/o/v/p`, incl. `C-w ArrowLeft/ArrowRight/C-h/C-l`) work in NOR, ASK and POP (and INS with an empty composer), so a stuck pane can always be left. `C-w C-w` / `C-w w` (other pane in a split, next pin otherwise) work there too; `C-w W` stays NOR.
`focusComposer()` (and so `settleMode`) never moves focus while a page popup other than the sidebar is open (a modal's focus trap would fight it).

**Ctrl+h / j / k / l = ← ↓ ↑ → everywhere** (one alias in `lookup()`, no extra table rows; help has one row): in NOR, ASK, LST and TXT they are exactly the plain `h` `j` `k` `l` of that mode (not inside a prefix sequence; Ctrl+Shift+letter is not ours). While a page popup is open (POP, also the composer's `/` menu) they dispatch a synthetic ArrowLeft/Down/Up/Right keydown + keyup to the focused element (or the popup); ours, so ignored by our listener. In an editable (composer, the card's "Something else" textarea, other inputs) they move the caret like the arrows (`caret.ts`: `Selection.modify` for contenteditable; `setSelectionRange` for text controls, up/down by logical lines keeping the column; a selection collapses) and the page never sees the key (Ctrl+H / Ctrl+K would delete). IME composition is ignored as for every key. `C-w …`, `C-u` `C-d` `C-f` `C-b`, `C-Tab`, `C-[` are unchanged.

**TXT** (our text sheet: `K` help, `D` dump; the open sheet's one `[data-kbd-scroll]` element is what moves):

| Keys | Action |
|---|---|
| `j` `ArrowDown` / `k` `ArrowUp` | 3 lines down / up |
| `C-d` / `C-u` | half screen down / up |
| `C-f` `Space` / `C-b` `S-Space` | one screen down / up |
| `g` / `G` | top / end |
| `h` `ArrowLeft` / `l` `ArrowRight` | scroll left / right by a third of the width (the dump is a `white-space:pre` textarea) |
| `y` | copy (same as the Copy button) |
| `q` | close |

The help is rendered as wrapping HTML rows (key column `fit-content(45%)`, wrapping only at ` / `; descriptions wrap) so it never scrolls sideways; its Copy text is still `helpText()`. Both scrollers carry `overflow:auto; overscroll-behavior:contain; touch-action:pan-x pan-y`. Finger scrolling is protected by a passive window-capture `touchstart`/`touchmove` listener (registered at document-start in main.ts) that calls `stopImmediatePropagation()` for touches inside our overlay (`isOurs`), so the page's own listeners can never `preventDefault` them; it never calls `preventDefault` itself. `C-Tab` may be swallowed by Safari — best effort.

## 4. Card (ASK) and lists (LST) — both on choice.ts

Choice keys: `j`/`ArrowDown` next (stop at last), `k`/`ArrowUp` previous; `k` on the first item calls
`onTopEdge` (card: set askAway for this path, blur to NOR, scroll up 56 px; list: stay). `1`–`9` pick
item N, `Enter`/`Space` pick current, `g` (card: leave like onTopEdge then scroll to top; list: first
item), `G` (list: last item; card: last item), Esc → `onEsc`.

- **Card focus**: focus the item element (`focus({preventScroll:false})`) and mark it with
  `data-kbd-sel` (outline via our injected style; remove the mark when focus leaves). Initial item =
  the one with `aria-pressed="true"`, else the first.
- **Pick (card)**: button → `click()`; textarea item → focus it (INS inside the card).
- **Auto-enter ASK** when a card appears (absent → present transition, per path), or when arriving
  at a session that has one, if: no popup, no our sheet, askAway not set, and (mode is NOR, or mode is
  INS with an empty composer). INS with a non-empty draft → toast "質問があります: Esc で回答" once per card.
- askAway is cleared when the card disappears, on `j`-at-bottom / `G` re-entry, and on Esc from INS.
- **List sheet**: our full-screen sheet (reuse ui.ts look: `data-kbd`, same style family as `sheet()`),
  one row per session: number (1-9), pin mark `★`, status glyph (`?` waiting, `…` running, `•` unread,
  `!` error), title, current marker. Items for `s`: the official pins first (display order), then the remaining
  `sessionLinks()` in sidebar order (`★` = official pin; nested children have none). Pick → close sheet, open
  the session. Extra list key: `p` (un)pins the selected item officially (re-render, keep cursor).
  Esc/`q` close. Initial cursor: current session if listed, else first.
- **Filter (`/` in LST, `lists.ts`).** `/` shows a one-line field (`/` + text) at the top of the sheet and
  focuses it. It is our own `<input data-kbd-filter>` (`isOurs`, so `isEditable` / `composer()` never see it and
  the mode stays LST; font-size 16px, so iOS does not zoom). Every `input` event (also during IME composition)
  re-filters: case-insensitive substring of the title, titles that start with the text first, otherwise the
  list's own order (`filterItems`); the cursor goes to the first match. Digits, `j k g G p` then work on the
  filtered rows (`all` = full list, `items` = shown rows; live refresh and `p` re-apply the filter and keep the
  cursor on the same session). No match: one line 「一致なし」, Enter does nothing.
  While the field has focus (`main.ts` `filterKey`, before the key table): `ArrowDown/Up`, `C-j/C-k`, `C-n/C-p`
  move the cursor (choice core), `Enter` opens the row, `C-h/C-l` move the caret, Backspace on an empty field
  leaves it; every other key is typed (never j/k/p/q, D/K/U) and is hidden from the page.
  Esc order (`onEsc` of the list config): field focused → leave the field, filter kept (an empty one is hidden);
  else filter active → clear it (cursor stays on the same session); else close. Ctrl+[ / Cmd+. are the same.

## 5. Esc / Ctrl+[ / Cmd+. (single `handleEsc`)

In order, first match wins:
1. Our sheet (help, dump, list; mode TXT / LST) open → close it. A list with a filter: leave the filter field → clear the filter → close (§4).
2. Focus in an editable:
   a. a page popup is open (e.g. the composer's `/` command menu) → real Escape: let it through;
      Ctrl+[/Cmd+.: dispatch a synthetic `Escape` keydown+keyup on the focused element.
   b. the editable is inside the card → back to ASK on the card's current item.
   c. otherwise → blur (draft kept), clear askAway for this path; if a card is pending → ASK, else NOR.
3. A page popup is open → if it is the open sidebar: click `sidebarClose()`. Else real Escape: let it
   through; Ctrl+[/Cmd+.: dispatch a synthetic Escape on the focused element (or `document.body`).
4. ASK → set askAway for this path, blur (focus nothing / body), NOR. Never stops the run.
5. NOR → if a count/prefix is pending, clear it. Else if `isBusy()` and no card: **two-press stop** —
   first Esc shows toast "もう一度 Esc で停止" and arms for 1.5 s; a second Esc within that window
   clicks `stopButton()` (toast "停止"). Otherwise nothing. Esc in NOR is always consumed (the page binds
   Escape to Stop; we must not let a stray Esc stop a run).

## 6. Pins and navigation (`pins.ts`, `nav.ts`)

- Pins are claude.ai's own. We keep no pin list: `pinnedPaths()` reads `pinnedLinks()`; the old
  `localStorage['kbd-claude.pins']` is removed once at start. A collapsed Pinned section with no rows is
  expanded first (`readyPins()`: press its toggle, wait ≤ 1 s) and left expanded.
- `setPinned(path, on)`: no-op when already so; one at a time (a second call → toast "処理中");
  press the row's "More options" button (synthetic pointerdown → mousedown → pointerup → mouseup → click,
  the one `press()` helper, also used for the item); wait ≤ 600 ms for a menu, else if the sidebar is
  shut open it (`sidebarTrigger`), press again, and shut it at the end; press the Pin / Unpin item; wait
  ≤ 2 s for the Pinned section to reflect it; restore the previous focus (so the mode stays NOR).
- Failure (no row button, no menu, no pin item, no change within 2 s): while the menu is still open close
  the menu with a synthetic Escape and toast 「公式のピン留めを操作できませんでした」. Nothing is sent anywhere.
- localStorage `kbd-claude.history` = last two distinct session paths (for `C-w p`).
- localStorage `kbd-claude.activity` = `{ [path]: epochMs }`, the 300 newest entries, paths only (`activity.ts`). The sidebar has no
  timestamp, so a session is stamped "now" when its sidebar status changes to a non-empty status or between statuses (compared with the
  last-seen statuses in memory, in the coalesced observer), on the first sight after load if it is Running / Awaiting input / Unread, when
  it is visited (`trackVisit`), and when Enter sends a message from it. Stamps are strictly increasing. `sortByActivity()` is pure (unit tested).
- `openSession(path)`: click the matching `a[data-row-main-button][href="<path>"]` (works while the
  sidebar is shut — SPA navigation); if `location.pathname` has not changed after 1.5 s, or no anchor →
  `location.assign(path + '#no_universal_links')`. Then (SPA case) wait for the new page's composer and
  apply §2 default mode (card → ASK, else INS).
- Keep `guardUniversalLinks()` and `killAppBanner()` unchanged.

## 7. Help (`K`)

Generated from keymap.ts (`helpItems()` structure; `helpText()` is its plain-text form, used for Copy): sections per mode (NOR, INS, ASK, LST, TXT, POP), `keys — desc`. Plus the self-check result and version.

## 8. Tests (all must pass; report absolute counts and %)

- `test/quiet.mjs`: the official full-screen "quiet hours" dialog (`__fx.quiet()`: a Base UI style modal in a body-level portal with a focus trap; clicks are logged as `quiet-open` / `quiet-adjust`). Single view (touch emulation) and split view (trusted mouse press: headless Chromium closes the page on a touch inside the shell's iframes); `BUILD=<file>` runs it against another build.
- New fixture `test/fixture-code.html`: a faithful mini clone of the real session page and open sidebar
  (same attributes / nesting for everything dom.ts uses, including the decoys: hidden
  `main[data-page]` with `div#box[role=textbox]`, the `aria-hidden` invisible duplicate Send, the shut
  sidebar at `left:-100%` with ≥ 6 session rows carrying statuses waiting/running/unread/none, a
  `[data-closed]` lingering menu). **Neutral placeholder text only** — never copy real message text or titles. Mini SPA: it renders `/code` (home) or `/code/session_<id>` from `location.pathname`;
  anchor clicks `pushState` + re-render; enough transcript rows to scroll (≥ 3 screens) with user rows
  carrying Rewind/Edit/Copy, tool rows with `data-cds-row-toggle`. `window.__fx` test API: `busy(on)`,
  `card(opts)` / `uncard()`, `popup()` (a `[data-cds-overlay][role=menu]` that closes on keydown
  Escape on document), `log` (array of `{type, …}` for stop/option/rewind/copy/toggle/escape/hardload),
  `rewindDisabled(on)`, `waiting(ids)`. Sidebar: the open button toggles `data-side-sheet`; Escape does
  **not** close it (so the test proves we click the close button).
- Serve it in Playwright with `page.route('https://claude.ai/**', …)` so the script runs on real
  `https://claude.ai/code/session_…` URLs (inject the built user.js with `addInitScript` as probe.mjs
  does; load Playwright via `test/lib.mjs` `loadPlaywright()`; never run `playwright install`).
- New test `test/code.mjs`, keyboard only, at 390×844 and 430×932, written as behaviour
  tables. Must cover every row of §3–§6, and in particular:
  - Esc ≡ Ctrl+[ table: for each context (INS, INS + `/` popup, INS in card textarea, NOR, NOR busy 1st
    and 2nd press, ASK, LST, help sheet, sidebar open, page popup) run once with `Escape` and once with
    `Control+BracketLeft` from the same starting state and assert identical resulting snapshots
    (mode, activeElement descriptor, popup open, sidebar state, `__fx.log` delta, scrollTop).
  - Card table: auto-enter from NOR; INS with draft → toast only; INS empty → ASK; j/k edge stop; k at
    first → NOR + scrolled up; j at bottom → ASK; G → ASK; digit pick logs option N and the card goes;
    Esc from ASK never logs `stop`.
  - The same edge-stop / digit / g / G rows run against the `s` list sheet (shared core).
  - `test/filter.mjs`: the `/` filter (fixture titles are replaced with neutral ones incl. a Japanese one): open, live narrowing, case, prefix first, Enter / ArrowDown / C-n / C-j, Esc order (also Ctrl+[ and Cmd+.), j/k/g/G/digits/p on filtered rows, 「一致なし」, `r` list, IME (`insertText`, composition), Backspace-leave; `BUILD=<file>` runs it against another build.
  - Scroll keys move `[data-transcript-list="shared"]`, never the window or the sidebar list.
  - Popup blocks table keys (j does not scroll) but D/K still work; a `[data-closed]` menu and the shut
    sidebar do not count as popups.
  - Official pins come from the fixture's Pinned section (re-rendered ~100 ms after Pin/Unpin in the row menu; closed menus linger 150 ms with `data-closed`; `?menu=nopin` / `?menu=needsidebar` / `?pinned=collapsed` variants; one nested child); navigation by anchor click does not log `hardload`.
  - Self-check: clean fixture → no `?`; fixture variant without `[data-transcript-list]` → chip has `?`.
  - 0 console errors / page errors.
- `test/probe.mjs` (fixture-v0, generic page) must pass too. If a probe expectation conflicts with this spec (e.g. Esc in NOR is now consumed),
  change the expectation to this spec.
- `npm test` runs build + unit + every suite. `split.mjs` is timing-sensitive: run suites one at a time.

## 9. Safari app banner (`banner.ts`)

Safari draws the Smart App Banner from `<meta name="apple-itunes-app">`, so it must be removed before Safari reads it
(`killAppBanner()` at document-start: first sweep, then a MutationObserver while parsing, then `<head>` only).
Observed once: right after the script was updated the dump said `removed 1` yet the viewport was 60 px shorter, i.e. the
injection came too late. Therefore at start we record `document.readyState`, the `<head>` child count, how many metas the
first sweep removed (`atStart`: already in the DOM = late injection) and how many the observer removed while parsing.
If `atStart > 0` we `location.reload()` **once**, guarded by `sessionStorage['kbd-claude.bannerReload']` (a timestamp; no second
automatic reload within 2 minutes; without sessionStorage no reload). The dump line reads
`app banner meta: removed N, present now P; start: readyState=… head children=…; removed at start A / while parsing B; auto reload: no|yes|skipped (<2 min)|unavailable`.
The Universal Links part (`#no_universal_links`) is unchanged.

Tests: probe.mjs (normal injection: no reload and the dump line; late injection via `page.evaluate(script)`: one reload,
none within 2 minutes, again after 3 minutes), code.mjs (TXT keys, 390/430 widths, full-screen dialog self-check),
touch.mjs (350 px wide, finger scrolling under a page `touchmove` that calls `preventDefault`).

## 10. Landscape two-pane view (`split.ts`)

On an iPhone in landscape (`matchMedia('(orientation: landscape)')` and `innerWidth >= 600`, unchanged for 400 ms; auto only when the screen's short side is under 500 px, so iPad / desktop never auto-split — `C-w v` still works there) a `/code*` page reopens as
`/code?kbd-split=<A>,<B>&f=a` (A = the current path, B = `previousPath()` = what `C-w p` opens, else `/code`). One script, three roles
(`role` in split.ts; the script has no `@noframes`, so it also runs in iframes):

- **normal**: the usual page plus the trigger. No trigger when the composer has a draft (toast; `C-w v` forces it), outside `/code`, in an iframe, or when
  `sessionStorage['kbd-claude.stay-single']` is set (by `C-w o`).
- **shell** (top frame, `?kbd-split=` in the URL): at document-start (`readyState === 'loading'`) `window.stop()` keeps the official app from running, then the
  document is replaced by two same-origin iframes (`<path>#no_universal_links`, `name=kbd-pane-a|b`) with a 1px divider and a viewport meta with
  `maximum-scale=1` (`startZoomGuard`). Injected too late: the body's children are hidden and the shell overlays them. It keeps the active pane and both paths
  and mirrors them into its own URL with `history.replaceState` (`f=a|b`), so a reload restores the pair. Portrait for 400 ms: `location.replace(active path)`.
  No `hello` from a pane within 8 s: toast "…の画面にスクリプトが入っていません" (nothing is sent). The shell has no key handling.
- **pane** (iframe whose top is the shell): the normal script, except no banner reload and no split trigger.
  The frame (ui.ts `frame()`) is the 3px mode colour in the active pane and a 1px `#888` line in the other.

Messages (`postMessage`, `{kbd:'kbd-split', type, …}`; both sides check `event.origin === location.origin` and the source window):
pane → shell `hello`, `path`, `active` (pointerdown / touchstart / trusted keydown / window focus), `pane` (`dir` left|right), `only`;
shell → pane `focus` (`settle`: run `settleMode`) and `blurred`, both carrying the shell state (active, hello per pane, noHello) for the dump.
Switching pane: the shell calls `iframe.contentWindow.focus()`, then sends `focus` with `settle`.

Keys (NOR, ASK, POP, and INS with an empty composer, in keymap.ts): `C-w h` / `C-w ArrowLeft` / `C-w C-h` left pane; `C-w l` / `C-w ArrowRight` / `C-w C-l` right pane;
`C-w o` back to one screen and stay single in this tab; `C-w v` split now (landscape). Outside a split the pane keys only toast. `C-w C-w` / `C-w w` switch to the other pane (Vim's window cycle); outside a split they are "next pin", as before.
After a pending prefix the next key goes to the sequence lookup, never to the Ctrl+h/j/k/l arrow alias.
`s` / `h` / `l` / `e` inside a pane work within that pane; the new path is sent to the shell.

Dump: `split: role=normal|shell|pane-a|pane-b …` with hello per pane, the active pane and `hasFocus`.

**Unwanted reloads / "sent to another session" (`split.ts`, `splitlog.ts`).** iOS sends portrait-shaped resizes while the page is hidden (lock screen, app switcher,
Control Centre, coming back from another app). Both the shell and the normal page's split watch go through one `watchOrientation()`:
- orientation / resize changes while `document.visibilityState !== 'visible'` are ignored (logged as `orientation change ignored`);
- after `visibilitychange` to visible, or a bfcache `pageshow` (`persisted`), nothing is decided for 1.5 s; the state is re-evaluated after that;
- a real rotation to portrait while visible still leaves after the 400 ms stable time.

Same pair back: when the shell leaves because of portrait (not `C-w o`) it saves `{a, b, f, at}` in `sessionStorage['kbd-claude.split-pair']`. `trySplit` (auto or `C-w v`)
reuses it (same A, B and f) when it is younger than 30 min and the current path equals the saved active pane's path; any other path means a new pair. `C-w o` clears it.

Split log: a ring buffer of the last 40 lines in `localStorage['kbd-claude.splitlog']` (the shell and both panes write to it), `<ISO time> <normal|shell|pane-a|pane-b> <event> <facts>`.
Events: `start` (navigation type, path, the shell's A/B/f), `leave`, `trySplit`, `visibilitychange`, `pagehide` / `pageshow`, `pane-reload`, `hello` (a pane's path differs from the shell's),
`banner reloadOnce`, and `reload-noticed` (a shell started with nav type `reload`, or a pane reloaded itself). Paths are hashed (`/code/session_<6-char FNV-1a>`), never raw.
The `D` dump has a `split log:` section.

Tests: `test/reload.mjs` (`BUILD=<file>` runs it against another build). Headless Chromium sends no resize / media-query events to the shell (it called `window.stop()`) and updates `innerWidth` late,
so the test sets the viewport, waits for `innerWidth`, then dispatches the `resize` itself; "hidden" is `Object.defineProperty(document, 'visibilityState', …)` plus a `visibilitychange` event.

Tests: `test/split.mjs` (fixture served on every claude.ai path, script via `context.addInitScript` into every frame; the fixture sets
`window.__appBooted`). Playwright notes: do not use `hasTouch`/`isMobile` there (touch emulation wipes a document that called `window.stop()`), and the shell
never fires `load`, so reload it with `waitUntil: 'commit'`.

Shell details (from the first device test): the app-banner meta is swept **before** `window.stop()` (Safari reads it
when loading stops; removing it afterwards left the banner up), and `killAppBanner(false)` keeps it out. The shell's
viewport meta has `viewport-fit=cover`; the pane row is padded with the full `env(safe-area-inset-*)` only on the Dynamic
Island side (`screen.orientation.type`: `landscape-primary` → left, `landscape-secondary` → right, unknown → both) and a
third of it on the other side (the rounded corner). The pane dumps' `split:` line carries the shell's `banner removed
before stop`, `orientation`, `island` and the computed padding.

## 11. Remaining usage, always visible (`usage.ts`)

One source, `usageNow(): {items:[{name,pct,resets?}], source:'api'|'dom'|'none', note}`; `startUsage()` runs it.
- **API (preferred):** same-origin `fetch('/api/organizations/<org>/usage', {credentials:'include'})`, org id from the cookie
  `lastActiveOrg`, else the first `uuid` of `GET /api/organizations`. Parsed tolerantly: every top-level object with a numeric
  `utilization` is an item (`five_hour` -> `5h`, `seven_day` -> `週`, `seven_day_opus` -> `週Opus`, `seven_day_sonnet` -> `週Sonnet`,
  other keys as they are). The exact shape is **unverified**; the dump's `usage:` line shows what the device really got.
- Refresh every 60 s, on `visibilitychange` (visible) and `focus`; never two requests at once. The last good result is cached in
  localStorage `kbd-claude.usage` = `{at, items}`; a cache younger than ~60 s is used instead of fetching (so the two panes of the split
  view share one request; a race of 2 is possible), and the `storage` event updates the other frame. Any failure (non-200, not JSON,
  no utilization) is recorded (`api: 404`, `api: not json`, `api: no utilization`, `api: no org`, `api: fetch error`) and backs off 5 min.
- **DOM fallback:** the aria-label of `usageButton()` (`Usage: Current session: 12%, Weekly · all models: 34%`), split at commas.
- **Chip:** `mode.ts refreshChip` appends ` · N%` (the 5h item, else the first) as a `<span data-kbd-usage>` inside the chip; amber `#f5a524`
  at >= 80, red `#ef4444` at >= 95; no segment when the source is `none`. `dataset.mode` stays the plain mode; the chip is still
  `pointer-events:none`.
- **Ring (`skin.ts`):** unchanged look, but fed from `usageNow()`, so it also works without the sidebar gauge (still only on `/code`).
  Ring tap and the `m` key open the same sheet.
- **Dump:** `usage: source=… items=[…] api: … cache age=…s dom-label="…"` right after the `split:` line.
- Tests: `test/usage.mjs` (fixture `fx-gauge` localStorage key adds the sidebar gauge; the API is answered by the test).
