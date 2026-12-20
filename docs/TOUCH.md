# kbd-claude userscript — touch layer spec (App-like swipes, bigger tap targets, no page jiggle)

Context: on iPhone Safari, claude.ai/code is hard to drive by touch compared with the Claude iOS app.
In the **app**, swiping a session to the right slides it away and reveals the
session list (interactive, follows the finger); in the list you tap a row to go back in. In **Safari**
a horizontal swipe does nothing (or, from the screen edge, Safari's own history "back"). Also: icons too small to tap, and the whole page jumping up/down (header cut off, composer
sliding under Safari's toolbar).

The phone layout of claude.ai/code already has the list: the sidebar sheet `#frame-peek-popover`
(`data-side-sheet="shut"|"open"`, always in the DOM, full-screen when open, offscreen at x = −width
when shut). Open button `button[data-testid="sidebar-compact-trigger"]`, close button
`button[data-phone-sheet-close]`. Session links inside it: `a[data-row-main-button][href^="/code/session_"]`.
The test fixtures (`test/fixture-touch.html`) reproduce this structure with neutral placeholder text.

## Decisions

1. **Swipe right** (sidebar shut) → open the sidebar list, following the finger.
2. **Swipe left** while the sidebar is open → close it (back to the session), following the finger.
3. No action for swipe left on a session page (the app has none either).
4. Make small icon buttons easier to hit (bigger hit area, same look).
5. Stop the page-level vertical jiggle.

## 1. Files and rules

- New `src/touch.ts` (`startTouch()`), called once from `main.ts` `start()`.
- **All selectors targeting the official page go in `src/dom.ts`**, in the block under the comment `// ---- touch layer ----`.
  Use these names (the other branch defines the same contract): `sidebar()`, `sidebarOpen()`,
  `sidebarTrigger()`, `sidebarClose()`; plus touch-only ones: `TAP_TARGETS` (selector list string),
  `hScrollable(el)` (nearest ancestor that scrolls horizontally, or null).
- In main.ts change only: one import and one `startTouch()` call (plus nothing else) — keep the diff
  minimal so it merges cleanly.
- No dependency additions. Target Safari 15 (esbuild `safari15`); the CSS `translate` property needs
  Safari 14.1 — fine.

## 2. Swipe recognizer (touch.ts)

Listeners on `document`, capture phase: `touchstart` (passive), `touchmove` (**non-passive**, so it can
`preventDefault` after a horizontal lock), `touchend` / `touchcancel` (passive).

Start a candidate gesture only if all hold:
- exactly one touch;
- start x is ≥ 24 px from both screen edges (Safari owns edge swipes for history; we cannot stop it,
  so we must not fight it);
- the target is not ours (`isOurs`), not in an editable, not inside an element that scrolls
  horizontally (`hScrollable`: `scrollWidth > clientWidth + 2` and computed `overflow-x` auto/scroll —
  code blocks, tables), not inside a page popup other than the sidebar (reuse `pagePopup()`
  semantics: a menu/dialog/overlay that is open);
- `getSelection()` is collapsed/empty.

Direction lock once the finger has moved ≥ 10 px:
- horizontal if `|dx| > 1.0 × |dy|`, else vertical → abandon (never preventDefault; the page scrolls
  normally);
- if the finger stayed within 10 px for > 350 ms before moving, abandon (long-press: text selection,
  the sidebar's own row drag `df-drag-shiftable`);
- a horizontal lock is kept only if the direction has an action: sidebar shut → `dx > 0`; sidebar
  open → `dx < 0`. Otherwise abandon.

While locked: `preventDefault()` every touchmove (stops vertical scroll and Safari's rubber band).

Commit on release if `|dx| ≥ 0.18 × innerWidth`, or velocity over the last ~80 ms ≥ 0.3 px/ms with
`|dx| ≥ 24 px`. Otherwise cancel (spring back). `touchcancel` always cancels.

## 3. Follow-the-finger (interactive sheet)

Move the official sheet with the **CSS `translate` property** (it composes with whatever `transform` /
`left` the page uses, so we never overwrite the page's own styles). Keep a record of every inline
style we touched and restore it exactly (empty string if it was unset).

- Opening (sidebar shut, sheet rect left = L0 ≈ −W): during drag set on the sheet
  `transition: none; translate: <clamp(dx, 0, W)>px 0`; also dim the page behind with our own overlay
  (`data-kbd`, black, opacity `0.25 × progress`, pointer-events none, z-index just below the sheet —
  read the sheet's computed z-index; if `auto`, put the overlay at a high z-index and the sheet above
  is not required: the overlay must never cover the sheet visually, so insert it as the sheet's
  previous sibling with `position: fixed`).
  If the sheet is not paintable while shut (computed `visibility: hidden` / `display: none` /
  `opacity: 0`), fall back to an **edge peek**: our own fixed panel at the left edge whose width follows
  `dx` (dark, with a "≡ 一覧" label), instead of moving the sheet.
- Commit (open): animate our `translate` to `W` px (≈ 160 ms ease-out). Then, in one step: set the sheet's
  inline `transition: none`, click `sidebarTrigger()`, and as soon as `data-side-sheet` becomes
  `open` (MutationObserver on that attribute; remove in the observer callback, i.e. before the next
  paint) remove our `translate`. Restore the inline `transition` two animation frames later.
  If `open` does not arrive within 600 ms, remove our styles anyway (no stuck state).
- Opening cancel: animate `translate` back to 0 (≈ 160 ms), then restore styles.
- Closing (sidebar open): during drag `translate: <clamp(dx, −W, 0)>px 0` on the sheet; commit →
  animate to `−W`, then same "transition none + click `sidebarClose()` + remove translate when
  `data-side-sheet` becomes `shut`" sequence; cancel → animate back to 0.
- At most one gesture at a time; a new touchstart during an animation is ignored.
- After every gesture (commit or cancel) the sheet and the page must have **no leftover inline styles
  from us** and our overlay/peek must be removed.

## 4. Bigger tap targets (CSS only, no layout change)

Inject one `<style data-kbd>`: for each selector in `TAP_TARGETS`, `position: relative` (only if the
computed position is `static` — do this in CSS with `:where()` so it has zero specificity and never
overrides a page rule; if the element is absolutely positioned the page rule wins, which is fine) and
`::after { content: ""; position: absolute; inset: -8px; }` (transparent). Never add margins, padding
or min-sizes (no layout change).

`TAP_TARGETS` (observed on the real page):
- `button[data-testid="sidebar-compact-trigger"]` (32×32 at top-left)
- `button[data-phone-sheet-close]`
- `[data-perf-region="header"] [role="toolbar"] button[data-cds-icon-only]`
- `button[data-testid="code-prompt-send"]`, `[data-composer-stop] button`
- `button[aria-label="Add"][aria-haspopup="menu"]` (composer +)
- `button[data-testid="jump-to-latest"]`

Skip any target that already has its own `::after` content (check `getComputedStyle(el, '::after').content`
at runtime for the first match and, if it is not `none`, use `::before` instead; if both are used, skip
that selector and record it for the dump).

## 5. Stop the page jiggle

- CSS: `html, body { overscroll-behavior: none; }` (Safari 16+; harmless before).
- Guard (only on `/code` paths): if the document itself scrolls (`document.scrollingElement.scrollTop`
  or `scrollLeft` ≠ 0) and no editable is focused (with an editable focused the on-screen keyboard may
  need the document offset), reset it to 0,0 — debounced to the end of scrolling (100 ms after the last
  `scroll` event on window). Count resets.
- Add to `dump.ts` header one line: `touch: doc scroll resets N, swipes opened A/closed B/cancelled C,
  tap targets K selectors (skipped: …), viewport inner WxH vv WxH scrollHeight S`.

## 6. Tests

- New fixture `test/fixture-touch.html` (neutral text only — never copy real text): session page with header toolbar icon buttons (32×32), the sidebar sheet
  `#frame-peek-popover` shut/open via `data-side-sheet` using `transform: translateX(-100%)` +
  `transition: transform .25s` (like a real sheet), trigger and close buttons that toggle the attribute
  and log clicks to `window.__fx.log`, a transcript scroller `[data-transcript-list="shared"]` with
  enough content to scroll vertically, a code block with horizontal overflow, an editable composer,
  and a document that is slightly taller than the viewport (so the jiggle guard has something to fix).
- New test `test/touch.mjs`: Playwright Chromium, context `hasTouch: true, isMobile: true`,
  viewports 390×844 and 430×932; serve the fixture for `https://claude.ai/code/session_test` via
  `page.route`; inject the built user.js with `addInitScript` (same as `test/probe.mjs`);
  drive touches with CDP `Input.dispatchTouchEvent` (touchStart / several touchMove / touchEnd with
  timestamps so velocity can be tested). Load Playwright via `loadPlaywright()` from
  `test/e2e/lib.mjs`; never run `playwright install`. Check:
  1. swipe right from x=60 by 60 % width → sidebar open, trigger clicked once;
  2. mid-drag (before release) the sheet's rect.left ≈ L0 + dx (±3 px);
  3. short slow swipe (20 % width, slow) → stays shut, no click, sheet back at L0, no leftover inline
     style (`sheet.getAttribute('style')` equals what it was before);
  4. fast flick (60 px in 60 ms) → opens;
  5. swipe left on the open sheet → shut, close clicked once, no leftovers;
  6. vertical swipe on the transcript → no open, and the transcript scrolled;
  7. swipe starting inside the horizontally scrollable code block → no open;
  8. swipe starting at x = 10 → ignored;
  9. long-press (400 ms still) then move right → ignored;
  10. swipe right while the sidebar is open → nothing; swipe left while shut → nothing;
  11. tap targets: `elementFromPoint` 6 px outside the trigger's box (left/below) returns the
      trigger (or its ::after host); the trigger's bounding box is unchanged by our CSS;
  12. jiggle guard: scroll the document by 40 px → back to 0 within 300 ms; with the composer focused
      → not reset;
  13. the dump contains the `touch:` line; 0 console errors / page errors.
- `touch.mjs` is part of `npm test`; the other suites must stay green.

## 7. App-like look (compared with the iOS app side by side)

Also: text size and layout differ from the app, and the app shows the **usage ring
("token balance") at the top right** of a session, which Safari does not.

Findings: the ring is the official usage gauge
`button[aria-label^="Usage:"]` (aria-label like `Usage: Weekly · all models: 8%, …`, contains an
`svg.-rotate-90` ring). It lives in the sidebar footer, so on the phone it is only visible while the
sidebar sheet is open; it is in the DOM all the time.

### 7.1 Usage ring at the top right
- Our own element (`data-kbd`), `position: fixed`, vertically centred on the session header
  (`[data-perf-region="header"]` rect; on /code home use the top 52 px band), right edge 8 px.
  32 px ring (SVG arc = first percentage in the label) with the number in the middle, like the app.
- Never insert it into the page's React tree. Reserve room with CSS:
  `[data-perf-region="header"] [role="toolbar"] { padding-inline-end: 44px }` (only if a header exists).
- Source: parse the **full** aria-label of `usageButton()` (dom.ts). All `N%` values → the ring shows
  the first (weekly, all models); if any value ≥ 80 % the ring turns amber, ≥ 95 % red.
  Update from the coalesced observer (attribute changes on that button) — cheap.
- Tap (or `T` in NORMAL — add to the keymap only if keymap.ts exists on this branch; otherwise skip the
  key) → our small sheet (reuse ui.ts `sheet()` style) listing every part of the label split on `, `
  and `·`, with a button "公式の表示" that opens the sidebar and clicks the official usage button.
- Hidden when the label is missing (chip self-check is the other branch's job).

### 7.2 Larger, app-like text and list rows (CSS only, all in the one `<style data-kbd>`)
- Do NOT use `zoom` (breaks fixed layout/vh on iOS). Text: `html { -webkit-text-size-adjust: <S>% !important; text-size-adjust: <S>% !important }`
  with S from localStorage `kbd-claude.textScale` (default 112). Note: desktop Chromium ignores it,
  so the test only checks the rule is present and the value follows the setting.
- Sidebar list closer to the app's list: inside `#frame-peek-popover`, set the row font variable
  `--df-row-font` to `calc(<current computed value> × 1.12)` (read it at runtime from
  `getComputedStyle(sidebar()).getPropertyValue('--df-row-font')`; skip if empty) and give
  session rows (`li[data-row]` that contain `a[href^="/code/session_"]`) `min-height: 48px` with
  vertically centred content. No other layout changes.
- Everything in 7.x must be removable by setting localStorage `kbd-claude.skin` = `off` (then inject
  nothing from §4, §7).

### 7.3 Style probe in the dump (so the next iteration is not blind)
Add a `## style probe` section to `dump.ts`: for each of these, if present, print selector → computed
`font-size / line-height / font-family (first family) / height / padding`:
transcript prose `[data-cds="Prose"]` (first visible), user message `[data-testid="user-message"]`,
composer `[data-testid="code-prompt-input"]`, header `[data-perf-region="header"]`, header title
`[data-perf-region="header"] h2`, a sidebar session row `li[data-row]`, the sidebar row link text,
`html` and `body`. Also print the values of the CSS variables `--cds-rem-scale`, `--df-row-font`,
`--df-phone-band` on `html`, `body` and the sidebar, and `visualViewport` size and
`devicePixelRatio`. Selectors stay in dom.ts (export a `STYLE_PROBES` list).

### 7.4 Tests (extend touch.mjs)
14. ring: fixture has a sidebar footer `button[aria-label="Usage: Weekly · all models: 8%, Session: 30%"]`
    → our ring shows `8`, is inside the viewport's top 60 px and right 50 px, does not overlap any
    header button's box (thanks to the padding rule); changing the label to 85 % → amber; tap → our
    sheet lists both parts; "公式の表示" opens the sidebar and logs a click on the usage button.
15. skin off (`kbd-claude.skin=off`, reload) → no ring, no tap-target or text-size CSS, swipes still work.
16. style probe section present in the dump with at least the html/body lines.

## Focus zoom guard
iOS Safari zooms the page when an editable gets focus (e.g. `i` from NORMAL). `startTouch()` keeps
`maximum-scale=1` in `<meta name="viewport">` (other parts kept; re-applied when the page rewrites or
replaces the meta). iOS still allows the user's own pinch zoom. The dump's `touch:` line shows the
visual viewport `scale` and the guard's meta content.
