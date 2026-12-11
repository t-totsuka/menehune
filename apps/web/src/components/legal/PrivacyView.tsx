'use client';
// プライバシーポリシーのページの中身（design.md の「PrivacyPage」、9.2、9.3）。章ごとに見出しを出し、
// 文面があれば文面を、なければ準備中の表示を出す。ログイン状態は見ない (9.4)
import type { PrivacySection } from '../../content/privacy';
import { useT } from '../../platform/i18n-client';
import { PendingNote } from '../shell/PendingNote';

export function PrivacyView({ sections }: { sections: readonly PrivacySection[] }) {
  const t = useT();
  return (
    <>
      <h1>{t('screen.privacy.title')}</h1>
      {sections.map((section) => {
        const headingId = `privacy-${section.id}`;
        return (
          <section key={section.id} className="l-stack" aria-labelledby={headingId}>
            <h2 id={headingId}>{t(section.headingKey)}</h2>
            {section.bodyKey === null ? <PendingNote /> : <p>{t(section.bodyKey)}</p>}
          </section>
        );
      })}
    </>
  );
}
