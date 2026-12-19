'use client';
// 公開範囲のアイコン（design.md の「VisibilityIcon」、9.6）。地球（ログインしていない人にも公開）と
// 錠前（ログインしたユーザのみ）の SVG で、形が違うので色だけに頼らない。包む要素に role="img" と
// 読み上げ用の名前（aria-label）と、マウスを載せたときの説明（title）を付ける。フォーカスはしない。
// 凡例のように、横に同じ説明の文字があるところでは decorative にして読み上げから外す。
// 形はモックアップ（mockups/assets/js/components/posts.js の VISIBILITY_SHAPES）と同じ
import { useT } from '../../platform/i18n-client';
import styles from './VisibilityIcon.module.css';

export interface VisibilityIconProps {
  /** ログインしていない人にも見せるか */
  guestVisible: boolean;
  /** 横に同じ説明があるとき（凡例）に、名前と説明を付けず、読み上げから外す */
  decorative?: boolean;
}

function GlobeShape() {
  return (
    <>
      <circle cx="8" cy="8" r="6.5" />
      <ellipse cx="8" cy="8" rx="2.75" ry="6.5" />
      <path d="M1.5 8h13" />
    </>
  );
}

function LockShape() {
  return (
    <>
      <rect x="3" y="7" width="10" height="7.5" rx="1" />
      <path d="M5 7V5a3 3 0 0 1 6 0v2" />
    </>
  );
}

export function VisibilityIcon({ guestVisible, decorative = false }: VisibilityIconProps) {
  const t = useT();
  const kind = guestVisible ? 'guests' : 'members';
  const label = guestVisible ? t('post-card.visibility.guests') : t('post-card.visibility.members');
  const a11y = decorative ? { 'aria-hidden': true as const } : { role: 'img', 'aria-label': label, title: label };
  return (
    <span className={styles.icon} data-visibility={kind} {...a11y}>
      <svg
        className={styles.svg}
        viewBox="0 0 16 16"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        aria-hidden="true"
        focusable="false"
      >
        {guestVisible ? <GlobeShape /> : <LockShape />}
      </svg>
    </span>
  );
}
