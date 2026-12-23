'use client';
// 出典表示のページの中身（design.md の「AttributionPage」、9.1、9.3）。章ごとに見出しを出し、項目があれば
// 名前、提供元、ライセンス、提供元へのリンクを、なければ準備中の表示を出す。ログイン状態は見ない (9.4)。
// 章に注記があれば章の末尾に出す（030 の 9.5。注記のない章の表示は変わらない）。
// 版の行（080 の 11.2）があれば、項目と注記のあいだに出す
import type { AttributionSection } from '../../content/attribution';
import { useT } from '../../platform/i18n-client';
import { PendingNote } from '../shell/PendingNote';

export function AttributionView({ sections }: { sections: readonly AttributionSection[] }) {
  const t = useT();
  return (
    <>
      <h1>{t('screen.attribution.title')}</h1>
      {sections.map((section) => {
        const headingId = `attribution-${section.id}`;
        return (
          <section key={section.id} className="l-stack" aria-labelledby={headingId}>
            <h2 id={headingId}>{t(section.headingKey)}</h2>
            {section.entries.length === 0 ? (
              <PendingNote />
            ) : (
              section.entries.map((entry) => (
                <dl key={`${entry.nameKey}-${entry.url}`}>
                  <dt>{t('screen.attribution.field.name')}</dt>
                  <dd>{t(entry.nameKey)}</dd>
                  <dt>{t('screen.attribution.field.provider')}</dt>
                  <dd>{t(entry.providerKey)}</dd>
                  <dt>{t('screen.attribution.field.license')}</dt>
                  <dd>{entry.license}</dd>
                  <dt>{t('screen.attribution.field.link')}</dt>
                  <dd>
                    <a href={entry.url}>{entry.url}</a>
                  </dd>
                </dl>
              ))
            )}
            {section.versionNote === undefined ? null : <p>{t(section.versionNote.key, section.versionNote.args)}</p>}
            {section.noteKey === undefined ? null : <p>{t(section.noteKey)}</p>}
          </section>
        );
      })}
    </>
  );
}
