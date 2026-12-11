'use client';
// テーマの切り替え（design.md の「ThemeSwitch」、8.1、8.3）。押すとすぐに <html data-theme> を書き換え
// （「システム設定に合わせる」は外す）、Server Action で Cookie に保存する。保存できなくても、
// そのページの表示は切り替わる。Cookie を書いた Server Action の応答でページは描き直されるが、
// サーバも同じ data-theme を付けるので表示は変わらない
import { useState } from 'react';
import { useT } from '../../platform/i18n-client';
import { setTheme } from '../../platform/preference-actions';
import { THEME_PREFERENCES, themeAttribute, type ThemePreference } from '../../platform/preference-values';
import { SwitchGroup } from './SwitchGroup';

const LABEL_KEYS = { system: 'toggle.theme.system', light: 'toggle.theme.light', dark: 'toggle.theme.dark' } as const;

export function ThemeSwitch({ initial }: { initial: ThemePreference }) {
  const t = useT();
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

  return (
    <SwitchGroup
      label={t('toggle.theme.label')}
      options={THEME_PREFERENCES.map((theme) => ({ value: theme, label: t(LABEL_KEYS[theme]) }))}
      selected={selected}
      onChoose={choose}
    />
  );
}
