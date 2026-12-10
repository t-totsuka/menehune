// トップページ（仮の本文）。準備中のページの部品（4.7）ができたら置き換える
import { getT } from '../platform/i18n-server';

export default async function TopPage() {
  const t = await getT();
  return (
    <main id="main" className="l-container l-stack">
      <h1>{t('screen.top.title')}</h1>
      <p>{t('pending.body')}</p>
    </main>
  );
}
