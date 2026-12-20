# kbd-claude

Vim-style keyboard control and touch fixes for **claude.ai/code** in iOS / iPadOS Safari, as a userscript for the "Userscripts" app (App Store).

> **Unofficial.** This is a community project. It is not affiliated with, endorsed by or sponsored by Anthropic. "Claude" and "claude.ai" belong to their owners; no logos or branding of Anthropic are used here.

## English summary

kbd-claude lets you drive claude.ai/code with a hardware keyboard only: modal keys (INS / NOR / ASK / LST / TXT / POP), jumping between your pinned sessions, a `/` filter in the session list, answering the question card by number, a landscape two-pane view for iPhone, a remaining-usage readout in a small chip, a coloured frame showing the current mode, and touch fixes (swipe to open the session list, bigger tap targets, no page jiggle).

- Install: install the Userscripts app, enable it in Safari, open the raw `dist/kbd-claude.user.js` URL, then use the "ぁあ" (page) menu in Safari and choose Userscripts to install it. Press `K` on claude.ai/code for the key list.
- The script reads and clicks the page's own elements, so it can break whenever claude.ai changes its markup.
- It makes **no network requests of its own**. The usage readout calls claude.ai's internal usage endpoint (same origin, with your existing session, from your own browser) and nothing is sent anywhere else.
- Build: `npm install && npm run build`. Tests: `npm test` (needs Playwright with a Chromium already installed).
- License: Apache-2.0.

## これは何か

claude.ai/code を、外付けキーボードだけで操作できるようにする Userscript です。公式の画面を作り直すことはせず、公式の要素を探してクリック・フォーカス・スクロールするだけです。主な対象は iPhone（縦 390〜430 px）の Safari + ハードウェアキーボード + Userscripts アプリです。

## 機能

### モード（Vim 風）

画面右端の小さなチップに今のモードが出ます。

| モード | いつ | 内容 |
| --- | --- | --- |
| INS | 入力欄にフォーカス中 | ほぼ全部のキーは公式画面へ。`Esc` / `Ctrl+[` / `Cmd+.` で NOR へ |
| NOR | 通常 | `j k g G` などで読み進める。数字を先に打つと回数指定 |
| ASK | 公式の質問カードが出ている | `j k` で選び、数字キーか `Enter` で決める |
| LST | 自前のセッション一覧 | `j k`、数字、`Enter`、`p`（ピン）、`/`（絞り込み）、`q`（閉じる） |
| TXT | ヘルプ／ダンプの文字表示 | スクロール、`y` でコピー、`q` で閉じる |
| POP | 公式のメニュー／ダイアログが開いている | メニューではキーは公式へ。ボタンのあるダイアログ（quiet hours の全画面など）は `j k` / `Tab` で選び `Enter` で押す |

どのキーでも `K` でキー一覧が開きます。

### キー一覧（抜粋、NOR）

`K` のヘルプは `src/keymap.ts` の表から自動生成されます。全部はそちらで確認してください。

| キー | 動作 |
| --- | --- |
| `j` `k` / `↓` `↑` | 1 行ずつスクロール（`5j` で 5 行）。末尾で質問があれば回答へ |
| `C-d` `C-u` / `C-f` `C-b` | 半画面／1 画面スクロール |
| `g` `G` | 先頭／末尾（`3g` で 3 番目の公式のピンを開く） |
| `{` `}` | 前／次のメッセージの先頭へ |
| `i` `a` `o` | 入力欄へ（INS） |
| `e` | 新しいセッション |
| `p` | 今のセッションを公式のピン留め／解除 |
| `q` | 公式のピンを外して次のピンへ |
| `h` `l` / `H` `L` / `C-Tab` `C-S-Tab` | 前／次の公式のピンへ（1 画面のときは `C-w C-w` でも次へ） |
| `C-w p` | 直前に見ていたセッションへ |
| `s` | セッション一覧（公式のピン優先、最近動いた順） |
| `r` | 入力待ちのセッションへ |
| `u` | 画面中央のユーザー発言まで巻き戻し |
| `m` | 残りの使用量（5 時間・週ごと、リセット時刻つき） |
| `z a` | 画面中央のツール行を開閉 |
| `y y` | 画面中央のメッセージをコピー |
| `C-w C-w` / `C-w h` `C-w l` / `C-w o` / `C-w v` | 2 画面: もう片方の画面へ／左右の画面へ／1 画面に戻す／今すぐ 2 画面 |
| `D` | 画面の骨組み（文字は伏せたもの）をダンプしてコピー。不具合報告用 |
| `K` | キー一覧 |

### 公式のピン

claude.ai 自身のピン留め機能を使います（自前のピン一覧は持ちません）。`p` で公式のメニュー経由でピン留め／解除し、`h` `l` や `N g` でピンしたセッションを順に渡り歩けます。

### セッション一覧の絞り込み

`s`（セッション一覧）や `r`（入力待ち）で `/` を押すと入力欄が出て、打った文字を含むセッションだけに絞り込みます（大文字小文字を区別しない、日本語可、前方一致を上に）。`↑` `↓` / `C-j` `C-k` / `C-n` `C-p` で選び `Enter` で開きます。`Esc` は 1 回目で入力欄を抜け（絞り込みは保持）、2 回目で解除、3 回目で一覧を閉じます。

### ASK カード

公式の質問カード（選択肢つき）が出ると自動で ASK になり、`j k`、数字キー、`Enter` で答えられます。実行を止めずに質問から離れることもできます。

### 横向き 2 画面表示

iPhone を横向きにすると、2 つのセッションを左右に並べて表示します（短辺 500 px 未満のとき自動。iPad やデスクトップでは自動では分割しません）。`C-w C-w`（Vim と同じ）でもう片方の画面へ、`C-w h` / `C-w l` で左右の画面へ切り替え、`C-w o` で 1 画面に戻します。画面をタップしても切り替わります。

### 残り使用率をチップに常時表示

チップに `INS · 19%` のように、claude.ai が報告する主要な枠（5 時間）の使用率を出します（80% 以上で橙、95% 以上で赤）。`m` で 5 時間・週ごとの一覧とリセット時刻が見られます。

### モード色のフレーム

画面の縁をモードごとの色で囲みます。2 画面のときは操作中の画面だけ太く色が付きます。

### タッチの補正

- 右スワイプでセッション一覧（サイドバー）を指に追従して開き、左スワイプで閉じる
- 小さなアイコンボタンのタップ範囲を拡大
- ページ全体が上下にぶれるのを抑える
- アプリに近い文字サイズと行間、右上の使用量リング
- Safari の「アプリで開く」バナーを抑止

## インストール（iPhone / iPad）

1. App Store で **Userscripts** アプリをインストールし、起動して保存先フォルダを選ぶ。
2. 設定 → Safari → 機能拡張 で Userscripts をオンにし、`claude.ai` へのアクセスを許可する。
3. Safari で次の URL を開く。
   `https://raw.githubusercontent.com/ksn0ky/kbd-claude/main/dist/kbd-claude.user.js`
4. アドレスバーの「ぁあ」→ **Userscripts** → インストール（Install）を選ぶ。
5. `https://claude.ai/code` を開き直し、`K` を押してキー一覧が出れば完了です。

更新は Userscripts アプリの更新確認で行われます。

## ビルドとテスト

```sh
npm install        # esbuild（テストには Playwright と Chromium が別途必要）
npm run build      # dist/kbd-claude.user.js と dist/kbd-claude.meta.js を生成
npm test           # build + unit + probe / code / touch / split / usage / quiet / filter（順番に実行）
npm run test:unit  # test/unit のみ
```

- 更新 URL は環境変数 `KBD_UPDATE_BASE` で決まります。`package.json` の `build` スクリプトの既定値は `https://raw.githubusercontent.com/ksn0ky/kbd-claude/main/dist` です。未設定で `npm run build:local` すると `@updateURL` / `@downloadURL` は出力されません。
- テストは Playwright の Chromium で、claude.ai を模した中立なサンプルページ（`test/fixture-*.html`）に対して実行します。`playwright install` は実行しません。既存のブラウザを `test/lib.mjs` が探します。
- `split.mjs` はタイミングに敏感なので、スイートは 1 つずつ順に走らせてください。
- 設計仕様は `docs/USERSCRIPT.md`、タッチ層の仕様は `docs/TOUCH.md` にあります。

## 免責・プライバシー

- 非公式のコミュニティ製です。Anthropic とは無関係で、承認や後援も受けていません。
- claude.ai のページの要素を読み取り・クリックして動くため、claude.ai の画面が変わるといつでも動かなくなることがあります。自己責任でお使いください。
- 使用率の表示は、あなた自身のブラウザから、すでにログインしているセッションで claude.ai 自身の内部の使用量エンドポイント（同一オリジンの `/api/organizations/…`）を呼びます。それ以外の場所には何も送りません。このスクリプトは外部への通信を一切行いません。
- localStorage（端末内）に保存するのは、最近見たセッションのパスと時刻、使用率のキャッシュだけです。`D` のダンプは文字を伏せた骨組みで、クリップボードにコピーされるだけです。

## ライセンス

Apache License 2.0 — `LICENSE` を参照してください。
