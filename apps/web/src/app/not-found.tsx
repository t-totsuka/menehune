// 見つからないページ（design.md の「NotFoundPage」、10.1）。共通レイアウトの中に、表示の言語で、
// 見つからない旨とトップへのリンクを出す。状態は 404
import Link from 'next/link';
import { getT } from '../platform/i18n-server';

export default async function NotFound() {
  const t = await getT();
  return (
    <>
      <h1>{t('error.not-found')}</h1>
      <p>
        <Link href="/">{t('error.back-to-top')}</Link>
      </p>
    </>
  );
}
