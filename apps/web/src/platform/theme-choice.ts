// テーマの選択の共通の振る舞い（design.md の「ChoiceHooks」、7.2、7.3）。ヘッダーのテーマの切り替えと
// 設定の画面が同じフックを使う。押すとすぐに <html data-theme> を書き換え（「システム設定に合わせる」は外す）、
// Server Action で Cookie に保存する（その端末だけ。会員の設定には保存しない）。保存できなくても、
// そのページの表示は切り替わる。Cookie を書いた Server Action の応答でページは描き直され、ヘッダーと設定の
// 画面の両方が新しい initial を受け取って同じ値になる
import { useState } from 'react';
import { setTheme } from './preference-actions';
import { themeAttribute, type ThemePreference } from './preference-values';

export function useThemeChoice(initial: ThemePreference): {
  selected: ThemePreference;
  choose(theme: ThemePreference): void;
} {
  const [selected, setSelected] = useState(initial);

  // 共通レイアウトはページを移っても残るので、ほかの場所（設定の画面など）でテーマが変わり、サーバから
  // 新しい値が届いたら、押された状態をそれに合わせる
  const [received, setReceived] = useState(initial);
  if (received !== initial) {
    setReceived(initial);
    setSelected(initial);
  }

  function choose(theme: ThemePreference) {
    setSelected(theme);
    const attribute = themeAttribute(theme);
    if (attribute === undefined) document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', attribute);
    // 保存の失敗（通信の失敗など）は無視する。そのページの表示は切り替わっており、次に開いたときに
    // 前のテーマに戻るだけなので、案内は出さない (8.3)
    setTheme(theme).catch(() => {});
  }

  return { selected, choose };
}
