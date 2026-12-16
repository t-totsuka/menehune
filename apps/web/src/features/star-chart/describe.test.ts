// 代替テキストとキャプションと地点の表示（design.md「Describe」）の単体テスト (3.6, 4.5, 5.5, 8.3, 8.4, 9.2, 10.1–10.4)
import { createTranslator, loadMessages } from '@menehune/i18n';
import { describe, expect, it } from 'vitest';
import type { ChartConditions } from './conditions';
import { captionOf, describeSky, placeLabelOf } from './describe';
import type { SkyScene } from './scene';

const ja = createTranslator(loadMessages('ja'));
const en = createTranslator(loadMessages('en'));

const SCENE: SkyScene = {
  daytime: false,
  stars: [],
  segments: [],
  bodies: [],
  cardinals: [],
  // 名前を 1 つも置けなかった図でも、代替テキストには地平線の上の全員を入れる (9.2)
  labels: [],
  visible: {
    bodies: [
      { id: 'moon', altitudeDeg: 20.7, azimuthDeg: 226 },
      { id: 'saturn', altitudeDeg: 54.3, azimuthDeg: 165 },
    ],
    namedStars: [
      { hr: 2491, azimuthDeg: 100 },
      { hr: 7001, azimuthDeg: 300 },
    ],
    constellations: ['ori', 'uma'],
  },
};

const context = (t: typeof ja) => ({ dateTime: '2026年11月16日 20:00', placeLabel: 'PLACE', t });

const conditions = (place: ChartConditions['place'], latitude = 35.6895, longitude = 139.6917): ChartConditions => ({
  at: '2026-11-16T20:00',
  latitude,
  longitude,
  place,
  limit: 5,
});

describe('describeSky', () => {
  it('tells the date, place, orientation, bodies, named stars and constellations in Japanese (10.1–10.4)', () => {
    expect(describeSky(SCENE, context(ja))).toBe(
      '2026年11月16日 20:00、PLACEの星空。天頂を中心にした全天図で、上が北、左が東です。' +
        '見えている天体：南西の空に月、南の空に土星。' +
        '主な星：シリウス（東）、ベガ（北西）。' +
        '星座：オリオン座、おおぐま座。',
    );
  });

  it('separates the English sentences with a space', () => {
    expect(describeSky(SCENE, { ...context(en), dateTime: '16 Nov 2026, 20:00' })).toBe(
      'The sky over PLACE at 16 Nov 2026, 20:00. All-sky chart centred on the zenith, with north at the top and east on the left. ' +
        'Visible bodies: Moon in the southwest, Saturn in the south. ' +
        'Main stars: Sirius (east), Vega (northwest). ' +
        'Constellations: Orion, Ursa Major.',
    );
  });

  it('adds the daytime note at the end only in daytime (8.3, 8.4)', () => {
    expect(describeSky({ ...SCENE, daytime: true }, context(ja))).toMatch(/星座：オリオン座、おおぐま座。昼間は明るい星も肉眼では見えません（参考表示）。$/);
    expect(describeSky(SCENE, context(ja))).not.toContain('昼間');
    expect(describeSky({ ...SCENE, daytime: true }, context(en))).toMatch(/Ursa Major\. In the daytime even bright stars/);
  });

  it('leaves out the sentences with nothing above the horizon', () => {
    const empty: SkyScene = { ...SCENE, visible: { bodies: [], namedStars: [], constellations: [] } };
    expect(describeSky(empty, context(ja))).toBe('2026年11月16日 20:00、PLACEの星空。天頂を中心にした全天図で、上が北、左が東です。');
  });
});

describe('captionOf', () => {
  it('tells the date, place and orientation under the chart (5.5)', () => {
    expect(captionOf(context(ja))).toBe('2026年11月16日 20:00・PLACE（上が北、左が東。空を見上げた向きの全天図）');
  });
});

describe('placeLabelOf', () => {
  it('shows a preset with its name and coordinates (3.6)', () => {
    expect(placeLabelOf(conditions({ kind: 'preset', code: '13' }), ja)).toBe('東京都 新宿区（東京都庁）（北緯 35.69°、東経 139.69°）');
    expect(placeLabelOf(conditions({ kind: 'preset', code: '13' }), en)).toMatch(/ \(35\.69°N, 139\.69°E\)$/);
  });

  it('shows a name from the URL as it is, with the coordinates (4.5)', () => {
    expect(placeLabelOf(conditions({ kind: 'named', name: '{name} <b>' }, 43.0642, 141.3469), ja)).toBe('{name} <b>（北緯 43.06°、東経 141.35°）');
  });

  it('shows other places with north or south latitude and east or west longitude (3.6)', () => {
    expect(placeLabelOf(conditions({ kind: 'coordinates' }, -33.8688, 151.2093), ja)).toBe('南緯 33.87°、東経 151.21°');
    expect(placeLabelOf(conditions({ kind: 'coordinates' }, 40.7128, -74.006), ja)).toBe('北緯 40.71°、西経 74.01°');
    expect(placeLabelOf(conditions({ kind: 'coordinates' }, -0.001, -0.004), en)).toBe('0.00°N, 0.00°E');
    expect(placeLabelOf(conditions({ kind: 'coordinates' }, -90, 180), en)).toBe('90.00°S, 180.00°E');
  });
});
