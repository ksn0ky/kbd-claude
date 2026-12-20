# Changelog / 変更履歴

## v0.1.2612201522 (2026-12-20)

- **Split view: no more unwanted reloads.** Orientation changes while the page is hidden (lock screen, app switcher) are ignored. After coming back, nothing is decided for 1.5 s. When you rotate back to landscape, the same pair of sessions and the same active pane come back.
  **2 画面: 勝手なリロードを防止。** 画面が見えていない間（ロック画面・アプリ切り替え）の向きの変化を無視します。戻ってから 1.5 秒は判断しません。横に戻したときは、同じセッションの組と、同じ選択中の画面に戻ります。
- **Split log.** The `D` dump now has a "split log" section, with session ids hashed. It helps find the cause of a reload.
  **分割ログ。** `D` のダンプに「split log」欄を追加しました（セッション ID はハッシュ化）。リロードの原因調査に使えます。

## v0.1.2612201415 (2026-12-20) — first public release / 最初の公開版

First public release of **kbd-claude**, a userscript for the iOS **Userscripts** app. It lets you use claude.ai/code on iPhone Safari with a hardware keyboard only.
**kbd-claude** の最初の公開版です。iPhone の Safari で、claude.ai/code を外付けキーボードだけで操作するための Userscript です（iOS の **Userscripts** アプリ用）。

> Unofficial. Not affiliated with or endorsed by Anthropic.
> 非公式です。Anthropic とは無関係で、承認も受けていません。

## Install / インストール
1. Install the **Userscripts** app from the App Store, and turn it on in Settings → Safari → Extensions. Allow `claude.ai`.
   App Store で **Userscripts** をインストールし、設定 → Safari → 機能拡張 でオンにして、`claude.ai` を許可します。
2. Open the `kbd-claude.user.js` link below (or the raw URL) in Safari. Then choose "ぁあ" (page menu) → Userscripts → Install.
   下の `kbd-claude.user.js`（または raw の URL）を Safari で開き、「ぁあ」→ Userscripts → インストール を選びます。
   `https://raw.githubusercontent.com/ksn0ky/kbd-claude/main/dist/kbd-claude.user.js`
3. Open https://claude.ai/code and press `K` to see the key list.
   https://claude.ai/code を開き、`K` でキー一覧を表示します。

## Features / 機能
- **Modes and frame.** Vim-like modes INS / NOR / ASK / LST / TXT / POP. A coloured frame and a small chip show the current mode.
  **モードと枠。** Vim 風のモード（INS / NOR / ASK / LST / TXT / POP）を、画面の縁の色と小さなチップで表示します。
- **Moving around.** `j k g G`, `C-d C-u`, `{ }`. `h l` move between the official pins. `s` is the session list and `r` the needs-input list. In both, `/` filters the list.
  **移動。** `j k g G`、`C-d C-u`、`{ }` でスクロールします。`h l` で公式のピンの間を移ります。`s` はセッション一覧、`r` は入力待ちの一覧で、どちらも `/` で絞り込めます。
- **Question cards.** Answer the AskUserQuestion card with `j k`, digits and `Enter`.
  **質問カード。** AskUserQuestion のカードに `j k`、数字、`Enter` で答えられます。
- **Two panes in landscape.** On iPhone, landscape shows two sessions side by side. `C-w C-w` moves to the other pane, `C-w h/l` to the left or right pane, `C-w o` goes back to one pane.
  **横向きの 2 画面。** iPhone を横にすると 2 つのセッションを並べて表示します。`C-w C-w` でもう片方へ、`C-w h/l` で左右へ移り、`C-w o` で 1 画面に戻ります。
- **Remaining usage.** The chip always shows the remaining usage. `m` shows the details.
  **残り使用率。** チップに常に表示します。`m` で詳しい内容を見られます。
- **Official dialogs.** In dialogs such as the "quiet hours" screen, choose a button with `j k` / `Tab` and press it with `Enter`.
  **公式のダイアログ。** quiet hours の画面などでは、`j k` / `Tab` でボタンを選び、`Enter` で押せます。
- **Touch fixes.** Open the sidebar with a swipe, larger tap targets, no page jiggle, and the Safari "Open in app" banner is suppressed.
  **タッチの補正。** スワイプでサイドバーを開けます。ボタンを押しやすくし、画面のぶれを抑え、Safari の「アプリで開く」バナーを消します。

## Privacy / プライバシー
- The script sends nothing to any server. The usage readout calls claude.ai's own usage endpoint (same origin, with your existing session).
  このスクリプトは外部へ何も送りません。使用率の表示は、claude.ai 自身の使用量エンドポイントを、ログイン中のセッションで呼ぶだけです（同一オリジン）。
- License: Apache-2.0.
  ライセンス: Apache-2.0。
