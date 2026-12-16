// 星図の画面（050 の design.md「StarChartPage」）(1.1, 1.3, 1.4, 4.1, 4.2)。
// URL の検索の引数を parseConditions で読み（指定がなければ東京と日本時間の今の分。正しくない値は既定値に置き換えて一覧にする）、
// その条件の空をサーバで読み込み（失敗は LoadResult のまま渡す）、StarChart に初期の値として渡す。
// 認証を見ない（未ログインでも表示する）
import { pendingMetadata } from '../../components/shell/pending-metadata';
import { parseConditions } from '../../features/star-chart/conditions';
import { loadSky } from '../../features/star-chart/load';
import { StarChart } from '../../features/star-chart/StarChart';
import { getT } from '../../platform/i18n-server';

// 題名のひな形に画面の題名を入れる（関数の名前は 020 のものを使い回す。中身は画面の題名を出すだけ）
export const generateMetadata = () => pendingMetadata('screen.star-chart.title');

interface StarChartPageProps {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** Next.js の searchParams を URLSearchParams にする（同じ名前が 2 つ以上なら、get がはじめの値を返す） */
function toUrlSearchParams(raw: Record<string, string | string[] | undefined>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(raw)) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) params.append(name, item);
  }
  return params;
}

export default async function StarChartPage({ searchParams }: StarChartPageProps) {
  const t = await getT();
  const { conditions, invalid } = parseConditions(toUrlSearchParams(await searchParams), new Date());
  const sky = await loadSky({ at: conditions.at, latitude: conditions.latitude, longitude: conditions.longitude });
  return (
    <>
      <h1>{t('screen.star-chart.title')}</h1>
      <StarChart initial={{ conditions, sky, invalid }} />
    </>
  );
}
