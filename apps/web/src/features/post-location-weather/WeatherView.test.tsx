import { screen } from '@testing-library/react';
import type { WeatherView as WeatherViewData } from '@menehune/shared';
import { describe, expect, it } from 'vitest';
import { renderWithI18n } from '../../test/render';
import { WeatherView } from './WeatherView';

/** 取得済みの天気。観測は UTC の 09:00（日本時間の 18:00） */
const AVAILABLE: WeatherViewData = {
  status: 'available',
  condition: 'partly-cloudy',
  temperatureC: 5,
  humidityPercent: 62,
  windSpeedMs: 3.4,
  observedAt: '2026-11-16T09:00:00.000Z',
};

const valueTexts = () => screen.getAllByRole('listitem').map((item) => item.textContent);

describe('WeatherView (7.4, 7.5, 7.7, 7.8, 7.9)', () => {
  it('取得中は「天気を取得しています」を読み上げられる状態（role="status"）として出し、数値と提供元を出さない (7.7)', () => {
    const { container } = renderWithI18n(<WeatherView weather={{ status: 'pending' }} />);
    expect(screen.getByRole('status').textContent).toBe('天気を取得しています');
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    expect(container.firstElementChild?.getAttribute('data-state')).toBe('pending');
  });

  it('取得できないときは「天気を取得できませんでした。」を role="status" で出す (7.8)', () => {
    const { container } = renderWithI18n(<WeatherView weather={{ status: 'unavailable' }} />);
    expect(screen.getByRole('status').textContent).toBe('天気を取得できませんでした。');
    expect(screen.queryByRole('list')).toBeNull();
    expect(container.firstElementChild?.getAttribute('data-state')).toBe('unavailable');
  });

  it('英語でも取得中と取得できないの文を出す', () => {
    const { unmount } = renderWithI18n(<WeatherView weather={{ status: 'pending' }} />, { locale: 'en' });
    expect(screen.getByRole('status').textContent).toBe('Getting the weather');
    unmount();
    renderWithI18n(<WeatherView weather={{ status: 'unavailable' }} />, { locale: 'en' });
    expect(screen.getByRole('status').textContent).toBe('Weather data is unavailable.');
  });

  it('取得済みは天候、気温（小数 1 桁）、湿度（整数）、風速（小数 1 桁）を °C、%、m/s で出す (7.4, 7.5)', () => {
    renderWithI18n(<WeatherView weather={AVAILABLE} />);
    expect(screen.getByText('晴れ時々くもり')).toBeTruthy();
    expect(valueTexts()).toEqual(['気温 5.0°C', '湿度 62%', '風速 3.4 m/s']);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('英語でも単位は °C、%、m/s のまま (7.5)', () => {
    renderWithI18n(<WeatherView weather={AVAILABLE} />, { locale: 'en' });
    expect(screen.getByText('Partly cloudy')).toBeTruthy();
    expect(valueTexts()).toEqual(['Temperature 5.0°C', 'Humidity 62%', 'Wind 3.4 m/s']);
  });

  it('桁をそろえる：氷点下と 0、湿度の整数、風速の 0 (7.4)', () => {
    renderWithI18n(
      <WeatherView
        weather={{ ...AVAILABLE, condition: 'snow', temperatureC: -12.3, humidityPercent: 100, windSpeedMs: 0 }}
      />,
    );
    expect(screen.getByText('雪')).toBeTruthy();
    expect(valueTexts()).toEqual(['気温 -12.3°C', '湿度 100%', '風速 0.0 m/s']);
  });

  it('観測の時刻を日本時間で出し、time 要素に元の時刻を持たせる (7.4)', () => {
    const { container, unmount } = renderWithI18n(<WeatherView weather={AVAILABLE} />);
    const time = container.querySelector('time');
    expect(time?.getAttribute('dateTime')).toBe('2026-11-16T09:00:00.000Z');
    expect(time?.textContent).toBe('2026年11月16日(月) 18:00 観測');
    unmount();
    const en = renderWithI18n(<WeatherView weather={AVAILABLE} />, { locale: 'en' });
    expect(en.container.querySelector('time')?.textContent).toBe('Observed at Mon, Nov 16, 2026, 18:00');
  });

  it('日本時間で日付が変わる観測も日本時間の日付で出す', () => {
    const { container } = renderWithI18n(<WeatherView weather={{ ...AVAILABLE, observedAt: '2026-11-16T15:00:00.000Z' }} />);
    expect(container.querySelector('time')?.textContent).toBe('2026年11月17日(火) 00:00 観測');
  });

  it('取得済みは提供元のリンク「Weather data by Open-Meteo.com」を添える (7.9)', () => {
    renderWithI18n(<WeatherView weather={AVAILABLE} />, { locale: 'en' });
    const link = screen.getByRole('link', { name: 'Weather data by Open-Meteo.com' });
    expect(link.getAttribute('href')).toBe('https://open-meteo.com/');
  });

  it('8 区分の天候をどれも辞書の名前で出す (7.4)', () => {
    const names = {
      clear: '晴れ',
      'partly-cloudy': '晴れ時々くもり',
      cloudy: 'くもり',
      rain: '雨',
      drizzle: '霧雨',
      snow: '雪',
      fog: '霧',
      thunderstorm: '雷雨',
    } as const;
    for (const [condition, name] of Object.entries(names)) {
      const { unmount } = renderWithI18n(
        <WeatherView weather={{ ...AVAILABLE, condition: condition as keyof typeof names }} />,
      );
      expect(screen.getByText(name)).toBeTruthy();
      unmount();
    }
  });
});
