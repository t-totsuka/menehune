'use client';
// 狭い幅のメニューの開閉（design.md の「MenuToggle」、7.9）。600px 未満では、メニュー（メインメニューと
// 道具）をボタンの後ろにまとめる（隠す・出すのは SiteHeader.module.css）。開閉の状態は aria-expanded と
// メニューの data-open で、制御する領域は aria-controls で示す。Escape で閉じてボタンにフォーカスを戻す。
// バーとメニューの中身は、サーバで描いた部品を受け取る
import { usePathname } from 'next/navigation';
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useT } from '../../platform/i18n-client';
import styles from './SiteHeader.module.css';

export function MenuToggle({ bar, children }: { bar: ReactNode; children: ReactNode }) {
  const t = useT();
  const menuId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  // 別のページに移ったら閉じる（共通レイアウトはページを移っても残るため）
  const pathname = usePathname();
  const [openedAt, setOpenedAt] = useState(pathname);
  if (openedAt !== pathname) {
    setOpenedAt(pathname);
    setOpen(false);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !open) return;
    setOpen(false);
    buttonRef.current?.focus();
  }

  return (
    <div className={styles.inner} onKeyDown={onKeyDown}>
      <div className={styles.bar}>
        {bar}
        <button
          ref={buttonRef}
          type="button"
          className={styles.toggle}
          aria-expanded={open}
          aria-controls={menuId}
          data-variant="secondary"
          onClick={() => setOpen(!open)}
        >
          <span aria-hidden="true">☰</span>
          {t('header.menu')}
        </button>
      </div>
      <div id={menuId} className={styles.menu} data-open={open ? '' : undefined}>
        {children}
      </div>
    </div>
  );
}
