'use client';
// 投稿したときの天気（design.md「画面の部品」の WeatherView）(7.4, 7.5, 7.7, 7.8, 7.9)。
// 取得中と取得できないときは、その文を読み上げられる状態（role="status"）として出す。
// 取得済みは天候、気温、湿度、風速、天気の時刻（日本時間、「{時刻} 時点」。値は観測ではなく気象モデルの推定値なので「観測」と書かない）と、提供元のリンクを出す。構造はモック集の mk-weather に合わせる。
// 単位は辞書の文に入っていて、どの言語でも °C、%、m/s（7.5）。桁はここでそろえる（気温と風速は小数 1 桁、湿度は整数）
import type { WeatherView as WeatherViewData } from '@menehune/shared';
import { useFormatDate, useT } from '../../platform/i18n-client';
import styles from './WeatherView.module.css';

/** 天気の提供元（Open-Meteo の利用の条件で、データを出す所の近くにこのリンクを置く） */
export const WEATHER_PROVIDER_URL = 'https://open-meteo.com/';

export interface WeatherViewProps {
  readonly weather: WeatherViewData;
}

export function WeatherView({ weather }: WeatherViewProps) {
  const t = useT();
  const formatDate = useFormatDate();
  if (weather.status !== 'available') {
    return (
      <div className={styles.weather} data-state={weather.status}>
        <p className={styles.message} role="status">
          {t(weather.status === 'pending' ? 'weather.pending' : 'weather.unavailable')}
        </p>
      </div>
    );
  }
  const values = [
    ['temperature', t('weather.temperature', { value: weather.temperatureC.toFixed(1) })],
    ['humidity', t('weather.humidity', { value: String(Math.round(weather.humidityPercent)) })],
    ['wind', t('weather.wind', { value: weather.windSpeedMs.toFixed(1) })],
  ] as const;
  return (
    <div className={styles.weather} data-state="available">
      <p className={styles.condition}>{t(`weather.condition.${weather.condition}`)}</p>
      <ul className={styles.values}>
        {values.map(([item, text]) => (
          <li key={item} className={styles.value} data-item={item}>
            {text}
          </li>
        ))}
      </ul>
      <p className={styles.observed}>
        {/* 天気の時刻は日本時間（formatDate の既定の時刻帯）で書く */}
        <time dateTime={weather.observedAt}>
          {t('weather.observed-at', { time: formatDate(weather.observedAt, 'datetime') })}
        </time>
      </p>
      <p className={styles.credit}>
        <a href={WEATHER_PROVIDER_URL}>{t('weather.credit')}</a>
      </p>
    </div>
  );
}
