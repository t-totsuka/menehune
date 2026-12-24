// 「場所と空のようす」の節（design.md「PlaceAndSky」）(4.5, 4.6, 5.1–5.3, 5.5, 5.6, 6.1–6.6, 7.3, 8.1–8.4)。
// Server の部品。投稿の詳細のページが、位置のある見られる投稿のときだけ PostDetailView の afterColumns に置く（5.1、5.2。7.4 でつなぐ）。
// - 見出し、地図（LeafletMap）、「{地名}（{公開精度}）」の説明。本人（own がある）には地点の印つきの地図と、
//   「ほかの人には {地名}（{公開精度}）として表示されています」を出す (4.5)。own は本人でなければキーがない (4.1、4.6)
// - 「国」以外：公開位置の点（円の中心、区域の代表点）で対象日の出没をその場所の時刻帯で読み、4 つの時刻と照合の範囲の注記を出す。
//   国外の時刻帯のずれは RiseSetTimes（formatDate）が添える (6.3)。読めなければ節の中に読み込みの誤りを出し、ほかは出す
// - 「国」以外：天気（WeatherView）と「この場所の星図を見る」（日の入りの 1 時間後、なければ 21 時。名前は starChartHref が 40 文字に切る）
// - 「国」：出没、天気、星図の導線を出さない (6.2、7.3、8.4)
// 構造はモック集の mk-location-panel（地図と、出没・天気の 2 つの塊）に合わせる。
// astronomy-events の入口は next/headers に依存するので、この部品（サーバ）からだけ読む
import type { IsoDate, LatLon, LocationPrecision, PublicLocation, WeatherView as WeatherViewData } from '@menehune/shared';
import Link from 'next/link';
import { getLocale, getT } from '../../platform/i18n-server';
import { AccuracyNote, LoadError, loadRiseSet, RiseSetTimes } from '../astronomy-events';
import { starChartHref } from '../star-chart';
import { LeafletMap } from './LeafletMap';
import type { MapConfig } from './map-config';
import { mapSubjectOf } from './map-subject';
import { describeMap, formatPlace } from './place-format';
import styles from './PlaceAndSky.module.css';
import { starChartTime } from './star-chart-time';
import { WeatherView } from './WeatherView';

/**
 * 投稿の詳細の応答の location（API の PostLocationView と同じ形）。
 * 詳細の応答の型は 5.2 で変わるので、AppType からではなく共有の型で組み立てる
 */
export interface PlaceAndSkyLocation {
  readonly public: PublicLocation;
  /** 「国」は null (7.3) */
  readonly weather: WeatherViewData | null;
  /** 本人だけ。本人でなければキーそのものがない (4.1) */
  readonly own?: LatLon & { readonly precision: LocationPrecision };
}

export interface PlaceAndSkyProps {
  readonly location: PlaceAndSkyLocation;
  /** 投稿の対象日（出没と星図の日付） */
  readonly targetDate: IsoDate;
  readonly mapConfig: MapConfig;
}

/** 節の見出しの id。詳細の画面に節は 1 つだけ */
const HEADING_ID = 'place-and-sky-heading';

/** 出没と星図に使う公開位置の点と時刻帯（「約 1 km」は円の中心、区域は代表点）。「国」は null (6.1、6.2、8.2) */
function skyPointOf(location: PublicLocation): { readonly point: LatLon; readonly timeZone: string } | null {
  switch (location.effective) {
    case 'exact':
    case 'municipality':
    case 'prefecture':
      return { point: location.point, timeZone: location.timeZone };
    case 'fuzzed-1km':
      return { point: location.center, timeZone: location.timeZone };
    case 'country':
      return null;
  }
}

export async function PlaceAndSky({ location, targetDate, mapConfig }: PlaceAndSkyProps) {
  const sky = skyPointOf(location.public);
  const [locale, t, riseSet] = await Promise.all([
    getLocale(),
    getT(),
    sky === null
      ? Promise.resolve(null)
      : loadRiseSet({ date: targetDate, observer: { ...sky.point, heightMeters: 0 }, timeZone: sky.timeZone }),
  ]);

  const own = location.own;
  const isOwner = own !== undefined;
  const placeText = formatPlace(location.public.place, locale);
  const precisionText = t(`location.precision.${location.public.effective}`);
  const description = describeMap(location.public, locale, { owner: isOwner });
  const subject = mapSubjectOf(location.public);
  const { domestic } = location.public;

  return (
    <section className={`l-stack ${styles.section}`} aria-labelledby={HEADING_ID}>
      <h2 id={HEADING_ID}>{t('screen.post-detail.location')}</h2>
      <div className={styles.body}>
        <div className={styles.place}>
          {isOwner ? (
            <LeafletMap
              mode="owner"
              subject={subject}
              exact={{ latitude: own.latitude, longitude: own.longitude }}
              domestic={domestic}
              description={description}
              config={mapConfig}
            />
          ) : (
            <LeafletMap mode="public" subject={subject} domestic={domestic} description={description} config={mapConfig} />
          )}
          <p className={styles.caption}>{t('map.caption', { region: placeText, precision: precisionText })}</p>
          {isOwner && <p className={styles.ownerNote}>{t('location.owner-note', { place: placeText, precision: precisionText })}</p>}
        </div>
        {sky !== null && riseSet !== null && (
          <div className={styles.details}>
            <div className={styles.block} data-block="rise-set">
              <h3>{t('location.panel.rise-set')}</h3>
              {riseSet.ok ? (
                <>
                  <AccuracyNote accuracy={riseSet.data.accuracy} />
                  <RiseSetTimes riseSet={riseSet.data} />
                </>
              ) : (
                <LoadError messageKey={riseSet.messageKey} />
              )}
            </div>
            {location.weather !== null && (
              <div className={styles.block} data-block="weather">
                <h3>{t('weather.label')}</h3>
                <WeatherView weather={location.weather} />
              </div>
            )}
            <p className={styles.starChart}>
              <Link
                href={starChartHref({
                  at: starChartTime(riseSet.ok ? riseSet.data : null, targetDate, sky.timeZone),
                  latitude: sky.point.latitude,
                  longitude: sky.point.longitude,
                  name: placeText,
                })}
              >
                {t('location.star-chart-link')}
              </Link>
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
