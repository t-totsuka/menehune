'use client';
// 描画中のエラーのページ（design.md の「ErrorPage」、10.2）。RootLayout の中に描くので共通レイアウトが残る。
// エラーの詳細（例外の文、スタックトレース）は画面にもログにも出さず、サーバのログと照合する digest だけをログに出す
import Link from 'next/link';
import { useEffect } from 'react';
import { useT } from '../platform/i18n-client';

export default function ErrorPage({ error }: { error: unknown; retry: () => void; reset: () => void }) {
  const t = useT();
  const digest = error instanceof Error && 'digest' in error ? String(error.digest) : undefined;
  useEffect(() => {
    console.error(`[web] render error (digest: ${digest ?? 'none'})`);
  }, [digest]);
  return (
    <>
      <h1>{t('error.server')}</h1>
      <p>
        <Link href="/">{t('error.back-to-top')}</Link>
      </p>
    </>
  );
}
