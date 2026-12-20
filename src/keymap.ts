/*
 * The one key table: mode x keys -> action. The K help sheet is generated from it; main.ts looks keys up here.
 * Key names: "j", "G", "ArrowDown", "Enter", "Space", "C-d" (Ctrl), "C-S-Tab" (Ctrl+Shift+Tab), "1-9" (any digit).
 * A space inside a spec means a sequence ("C-w W", "z a"). Esc / Ctrl+[ / Cmd+. are not looked up here: they all go
 * through handleEsc (main.ts); they are listed below for the help only.
 */

export type Mode = 'INS' | 'NOR' | 'ASK' | 'LST' | 'TXT' | 'POP';

export type Act =
  | 'down' | 'up' | 'halfDown' | 'halfUp' | 'pageDown' | 'pageUp' | 'top' | 'bottom' | 'rowPrev' | 'rowNext'
  | 'send' | 'focusComposer' | 'newSession' | 'pinToggle' | 'pinUnpinNext' | 'pinPrev' | 'pinNext' | 'lastVisited'
  | 'paneOther' | 'paneLeft' | 'paneRight' | 'splitOnly' | 'splitNow' | 'listSessions' | 'listWaiting' | 'rewind' | 'usage' | 'toggleRow' | 'yank'
  | 'dump' | 'help'
  | 'c.next' | 'c.prev' | 'c.pick' | 'c.first' | 'c.last' | 'c.digit'
  | 'l.pin' | 'l.close' | 'l.filter'
  | 't.down' | 't.up' | 't.halfDown' | 't.halfUp' | 't.pageDown' | 't.pageUp' | 't.top' | 't.bottom' | 't.left' | 't.right' | 't.copy' | 't.close';

export interface Bind {
  act: Act;
  modes: Mode[];
  keys: string[];
  desc: string;
  /** Works in every mode except INS (diagnostics): also while a popup, a card or a list is open. */
  always?: boolean;
  /** Keys that also work while the composer has focus. */
  ins?: string[];
  /** Keys that also work while the composer has focus, but only when it is empty. */
  insEmpty?: string[];
}

const NOR: Mode[] = ['NOR'];
const CHOICE: Mode[] = ['ASK', 'LST'];
/** Window keys (C-w ...) also work while an official popup or card is open, so a stuck pane can always be left. */
const WIN: Mode[] = ['NOR', 'ASK', 'POP'];

export const TABLE: Bind[] = [
  { act: 'down', modes: NOR, keys: ['j', 'ArrowDown'], desc: '1 行下へ（数字で N 行。末尾で質問があれば回答へ）' },
  { act: 'up', modes: NOR, keys: ['k', 'ArrowUp'], desc: '1 行上へ（数字で N 行）' },
  { act: 'halfDown', modes: NOR, keys: ['C-d'], desc: '半画面下へ' },
  { act: 'halfUp', modes: NOR, keys: ['C-u'], desc: '半画面上へ' },
  { act: 'pageDown', modes: NOR, keys: ['C-f'], desc: '1 画面下へ' },
  { act: 'pageUp', modes: NOR, keys: ['C-b'], desc: '1 画面上へ' },
  { act: 'top', modes: NOR, keys: ['g'], desc: '先頭へ（N g: N 番目の公式のピンを開く）' },
  { act: 'bottom', modes: NOR, keys: ['G'], desc: '末尾へ（質問があれば回答へ）' },
  { act: 'rowPrev', modes: NOR, keys: ['{'], desc: '前のメッセージの先頭へ' },
  { act: 'rowNext', modes: NOR, keys: ['}'], desc: '次のメッセージの先頭へ' },
  { act: 'send', modes: [], ins: ['Enter'], keys: ['Enter'], desc: 'Enter で送信（Shift+Enter は改行）' },
  { act: 'focusComposer', modes: NOR, keys: ['i', 'a', 'o'], desc: '入力欄へ（INS）' },
  { act: 'newSession', modes: NOR, keys: ['e'], desc: '新しいセッション' },
  { act: 'pinToggle', modes: NOR, keys: ['p'], desc: '今のセッションを公式のピン留め／解除' },
  { act: 'pinUnpinNext', modes: NOR, keys: ['q'], desc: '公式のピンを外して次のピンへ（無ければ新規）' },
  { act: 'pinPrev', modes: NOR, keys: ['h', 'H', 'C-S-Tab', 'C-w W'], ins: ['C-S-Tab'], insEmpty: ['C-w W'], desc: '前の公式のピンへ' },
  { act: 'pinNext', modes: NOR, keys: ['l', 'L', 'C-Tab'], ins: ['C-Tab'], desc: '次の公式のピンへ' },
  { act: 'paneOther', modes: WIN, keys: ['C-w C-w', 'C-w w'], insEmpty: ['C-w C-w', 'C-w w'], desc: '2 画面: もう片方の画面へ（1 画面では次の公式のピンへ）' },
  { act: 'lastVisited', modes: WIN, keys: ['C-w p'], insEmpty: ['C-w p'], desc: '直前に見ていたセッションへ' },
  { act: 'paneLeft', modes: WIN, keys: ['C-w h', 'C-w ArrowLeft', 'C-w C-h'], insEmpty: ['C-w h', 'C-w ArrowLeft', 'C-w C-h'], desc: '2 画面: 左の画面へ（横向き）' },
  { act: 'paneRight', modes: WIN, keys: ['C-w l', 'C-w ArrowRight', 'C-w C-l'], insEmpty: ['C-w l', 'C-w ArrowRight', 'C-w C-l'], desc: '2 画面: 右の画面へ（横向き）' },
  { act: 'splitOnly', modes: WIN, keys: ['C-w o'], insEmpty: ['C-w o'], desc: '1 画面に戻す（このタブでは自動で 2 画面にしない）' },
  { act: 'splitNow', modes: WIN, keys: ['C-w v'], insEmpty: ['C-w v'], desc: '今すぐ 2 画面にする（横向きのとき。下書きがあっても）' },
  { act: 'listSessions', modes: NOR, keys: ['s'], desc: 'セッション一覧（公式のピン優先）' },
  { act: 'listWaiting', modes: NOR, keys: ['r'], desc: '入力待ちのセッションへ' },
  { act: 'rewind', modes: NOR, keys: ['u'], desc: '画面中央のユーザー発言まで巻き戻し' },
  { act: 'usage', modes: NOR, keys: ['m'], desc: '残りの使用量（5 時間・週ごと、リセット時刻つき）' },
  { act: 'toggleRow', modes: NOR, keys: ['z a'], desc: '画面中央のツール行を開閉' },
  { act: 'yank', modes: NOR, keys: ['y y'], desc: '画面中央のメッセージをコピー' },

  { act: 'c.next', modes: CHOICE, keys: ['j', 'ArrowDown'], desc: '次の選択肢' },
  { act: 'c.prev', modes: CHOICE, keys: ['k', 'ArrowUp'], desc: '前の選択肢（先頭で k: 質問から離れる／一覧では止まる）' },
  { act: 'c.digit', modes: CHOICE, keys: ['1-9'], desc: 'N 番目を選ぶ' },
  { act: 'c.pick', modes: CHOICE, keys: ['Enter', 'Space'], desc: '今の選択肢を選ぶ' },
  { act: 'c.first', modes: CHOICE, keys: ['g'], desc: '先頭へ（質問では離れて先頭までスクロール）' },
  { act: 'c.last', modes: CHOICE, keys: ['G'], desc: '最後の選択肢へ' },
  { act: 'c.next', modes: ['POP'], keys: ['j', 'ArrowDown', 'Tab', 'C-j'], desc: '公式のダイアログ（メニュー以外）: 次のボタン（末尾から先頭へ回る）' },
  { act: 'c.prev', modes: ['POP'], keys: ['k', 'ArrowUp', 'S-Tab', 'C-k'], desc: '公式のダイアログ: 前のボタン（先頭から末尾へ回る）' },
  { act: 'c.pick', modes: ['POP'], keys: ['Enter', 'Space'], desc: '公式のダイアログ: 今のボタンを押す（全画面の案内は「Open」系のボタンから始まる）' },
  { act: 'l.pin', modes: ['LST'], keys: ['p'], desc: '選択中のセッションを公式のピン留め／解除' },
  { act: 'l.close', modes: ['LST'], keys: ['q'], desc: '一覧を閉じる' },
  { act: 'l.filter', modes: ['LST'], keys: ['/'], desc: '絞り込み（タイトルの部分一致。前方一致が先頭。数字・j/k・p は絞り込み後の行に効く）' },

  { act: 't.down', modes: ['TXT'], keys: ['j', 'ArrowDown'], desc: '3 行下へ' },
  { act: 't.up', modes: ['TXT'], keys: ['k', 'ArrowUp'], desc: '3 行上へ' },
  { act: 't.halfDown', modes: ['TXT'], keys: ['C-d'], desc: '半画面下へ' },
  { act: 't.halfUp', modes: ['TXT'], keys: ['C-u'], desc: '半画面上へ' },
  { act: 't.pageDown', modes: ['TXT'], keys: ['C-f', 'Space'], desc: '1 画面下へ' },
  { act: 't.pageUp', modes: ['TXT'], keys: ['C-b', 'S-Space'], desc: '1 画面上へ' },
  { act: 't.top', modes: ['TXT'], keys: ['g'], desc: '先頭へ' },
  { act: 't.bottom', modes: ['TXT'], keys: ['G'], desc: '末尾へ' },
  { act: 't.left', modes: ['TXT'], keys: ['h', 'ArrowLeft'], desc: '左へ（ダンプの横スクロール）' },
  { act: 't.right', modes: ['TXT'], keys: ['l', 'ArrowRight'], desc: '右へ（ダンプの横スクロール）' },
  { act: 't.copy', modes: ['TXT'], keys: ['y'], desc: 'コピー（「コピー」ボタンと同じ）' },
  { act: 't.close', modes: ['TXT'], keys: ['q'], desc: '閉じる' },

  { act: 'dump', modes: [], always: true, keys: ['D'], desc: '画面の骨組みをダンプ（クリップボードにコピーして表示）' },
  { act: 'help', modes: [], always: true, keys: ['K'], desc: 'キー一覧' },
];

/** Help-only rows for the Esc family (they are handled by handleEsc, not looked up in TABLE). */
const ESC_HELP: Array<{ modes: Mode[]; keys: string; desc: string }> = [
  { modes: ['INS'], keys: 'Esc / C-[ / Cmd+.', desc: '入力欄から出る（下書きは残る。質問があれば回答へ）' },
  { modes: ['NOR'], keys: 'Esc / C-[ / Cmd+.', desc: '実行中なら 2 回押して停止（1 回目は確認のみ）' },
  { modes: ['ASK'], keys: 'Esc / C-[ / Cmd+.', desc: '質問から離れる（実行は止めない）' },
  { modes: ['LST'], keys: 'Esc / C-[ / Cmd+.', desc: '絞り込み欄にいれば欄を出る（絞り込みは残る）→ 絞り込みを解除 → 一覧を閉じる' },
  { modes: ['LST'], keys: '絞り込み欄: ↓ ↑ / C-n C-p / C-j C-k', desc: '絞り込み欄にフォーカス中: 絞り込んだ行のカーソル移動（j/k などの文字は欄に入る）' },
  { modes: ['LST'], keys: '絞り込み欄: Enter', desc: 'カーソルの行を開く（既定は最初の一致。一致なしなら何もしない）' },
  { modes: ['LST'], keys: '絞り込み欄: Backspace', desc: '欄が空のとき、欄を出る' },
  { modes: ['TXT'], keys: 'Esc / C-[ / Cmd+.', desc: '閉じる' },
  { modes: ['POP'], keys: 'Esc / C-[ / Cmd+.', desc: '公式のメニューやダイアログを閉じる（サイドバーは閉じるボタン。全画面の案内は閉じられず、ヒントを出す）' },
];

const parts = (spec: string): string[] => spec.split(' ');

/** Keys of `b` that are active in `mode`. `insEmpty` = the composer has focus and is empty. */
function keysFor(b: Bind, mode: Mode, insEmpty: boolean): string[] {
  if (mode === 'INS') return [...(b.ins || []), ...(insEmpty ? b.insEmpty || [] : [])];
  if (b.always) return b.keys;
  return b.modes.includes(mode) ? b.keys : [];
}

const same = (spec: string, tok: string): boolean => (spec === '1-9' ? /^[1-9]$/.test(tok) : spec === tok);

export type Lookup = { bind: Bind } | 'prefix' | null;

/** Ctrl+h/j/k/l = left/down/up/right everywhere: outside editables and popups they are the plain h/j/k/l of the mode (aliased here, no extra table rows). */
export const CTRL_NAV: Record<string, string> = { 'C-h': 'h', 'C-j': 'j', 'C-k': 'k', 'C-l': 'l' };
export const ARROW_OF: Record<string, string> = { h: 'ArrowLeft', j: 'ArrowDown', k: 'ArrowUp', l: 'ArrowRight' };

/** Match the typed key sequence `toks` in `mode`: a binding, "prefix" (a longer sequence may follow) or null. */
export function lookup(mode: Mode, toks: string[], insEmpty = false): Lookup {
  if (toks.length === 1 && CTRL_NAV[toks[0]] && mode !== 'INS' && mode !== 'POP') toks = [CTRL_NAV[toks[0]]];
  let prefix = false;
  for (const b of TABLE) {
    for (const spec of keysFor(b, mode, insEmpty)) {
      const p = parts(spec);
      if (p.length < toks.length || !toks.every((t, i) => same(p[i], t))) continue;
      if (p.length === toks.length) return { bind: b };
      prefix = true;
    }
  }
  return prefix ? 'prefix' : null;
}

/** Key name in table notation. Null for Cmd / Alt combos (not ours). */
export function keyName(e: KeyboardEvent): string | null {
  if (e.metaKey || e.altKey) return null;
  if (e.key === 'Control' || e.key === 'Shift' || e.key === 'Alt' || e.key === 'Meta') return null; // a bare modifier must not break a prefix sequence
  const k = e.key === ' ' ? 'Space' : e.key;
  if (e.ctrlKey) return 'C-' + (e.shiftKey && k.length > 1 ? 'S-' : '') + (k.length === 1 ? k.toLowerCase() : k);
  return e.shiftKey && k.length > 1 ? 'S-' + k : k;
}

const MODE_TITLE: Record<Mode, string> = {
  INS: '[INS] 入力欄にフォーカス（ほぼ全部のキーは公式画面へ）',
  NOR: '[NOR] 数字 N を先に打つと回数指定',
  ASK: '[ASK] 公式の質問カード',
  LST: '[LST] セッション一覧',
  TXT: '[TXT] ヘルプ／ダンプの文字表示（指でもスクロールできます）',
  POP: '[POP] 公式のメニュー／ダイアログが開いている間',
};

/** One line of the K sheet: structured, so the sheet can wrap it and helpText() can print it. */
export type HelpItem =
  | { t: 'text'; text: string }
  | { t: 'head'; text: string }
  | { t: 'row'; keys: string; desc: string }
  | { t: 'gap' };

/** The K sheet content, generated from TABLE. `selfNote` (e.g. an official full-screen view) replaces the missing-parts list. */
export function helpItems(version: string, selfMissing: string[], selfNote = ''): HelpItem[] {
  const L: HelpItem[] = [{ t: 'text', text: `kbd-claude userscript ${version}` },
    { t: 'text', text: `self-check: ${selfNote || (selfMissing.length ? 'missing ' + selfMissing.join(', ') : 'ok')}` }, { t: 'gap' }];
  const row = (keys: string, desc: string) => L.push({ t: 'row', keys, desc });
  for (const m of ['NOR', 'INS', 'ASK', 'LST', 'TXT', 'POP'] as Mode[]) {
    L.push({ t: 'head', text: MODE_TITLE[m] });
    for (const b of TABLE) {
      if (b.always) continue; // always-keys are listed once, below
      const keys = m === 'INS' ? [...(b.ins || []), ...(b.insEmpty || [])] : b.modes.includes(m) ? b.keys : [];
      if (keys.length) row(keys.join(' / ') + (m === 'INS' && b.insEmpty && !b.ins ? ' *' : ''), b.desc);
    }
    for (const x of ESC_HELP) if (x.modes.includes(m)) row(x.keys, x.desc);
    if (m === 'INS') L.push({ t: 'text', text: '  （* は入力欄が空のときだけ）' });
    L.push({ t: 'gap' });
  }
  L.push({ t: 'head', text: '[どこでも（INS 以外）]' });
  for (const b of TABLE) if (b.always) row(b.keys.join(' / '), b.desc);
  row('C-h / C-j / C-k / C-l', '← ↓ ↑ → と同じ（NOR・ASK・LST・TXT は h/j/k/l と同じ。入力欄ではカーソル移動、公式のメニュー等は矢印キー）');
  L.push({ t: 'gap' }, { t: 'text', text: '  その他のキーは公式画面にそのまま渡します。' });
  return L;
}

/** The K sheet as plain text (what the Copy button copies). */
export function helpText(version: string, selfMissing: string[], selfNote = ''): string {
  return helpItems(version, selfMissing, selfNote).map((x) =>
    x.t === 'row' ? `  ${x.keys.padEnd(22)} ${x.desc}` : x.t === 'gap' ? '' : x.text).join('\n');
}
