import { screen, within } from '@testing-library/react';
import type { PlaceName, PublicLocation, WeatherView } from '@menehune/shared';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LoadResult, RiseSetData } from '../astronomy-events';
import type { MapConfig } from './map-config';

// 「場所と空のようす」（design.md「PlaceAndSky」）の部品のテスト (4.5, 5.1–5.3, 5.6, 6.1–6.6, 7.3, 8.1–8.4)。
// 出没の読み込み（astronomy-events の load）を差し替え、地図（LeafletMap）は受けた props を属性に写す代わりの部品にする
// （Leaflet そのものは LeafletMap.test.tsx が確かめる）。言語は Cookie の locale で決める（既定は ja）
const seams = vi.hoisted(() => ({
  riseSet: null as LoadResult<RiseSetData> | null,
  locale: undefined as string | undefined,
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => (name === 'locale' && seams.locale !== undefined ? { value: seams.locale } : undefined) }),
  headers: async () => new Headers(),
}));
vi.mock('../astronomy-events/load', () => ({
  loadRiseSet: vi.fn(async () => seams.riseSet),
  loadEvents: vi.fn(),
}));
vi.mock('./LeafletMap', () => ({
  LeafletMap: (props: Record<string, unknown>) => (
    <div
      data-testid="map"
      data-mode={String(props['mode'])}
      data-subject={JSON.stringify(props['subject'])}
      data-exact={props['exact'] === undefined ? undefined : JSON.stringify(props['exact'])}
      data-domestic={String(props['domestic'])}
    >
      {String(props['description'])}
    </div>
  ),
}));

const { PlaceAndSky } = await import('./PlaceAndSky');
const { loadRiseSet } = await import('../astronomy-events/load');
const { renderWithI18n } = await import('../../test/render');

const CONFIG: MapConfig = {
  tileUrl: 'https://tiles.example/{z}/{x}/{y}.png',
  attribution: '地理院タイル',
  attributionUrl: 'https://maps.gsi.go.jp/development/ichiran.html',
  maxZoom: 18,
  maxZoomAbroad: 8,
};

const JAPAN = { code: 'JP', ja: '日本', en: 'Japan' } as const;
const NAGANO = { code: '20', ja: '長野県' } as const;
const MINAMIMAKI: PlaceName = { country: JAPAN, prefecture: NAGANO, municipality: '南牧村' };
const POINT = { latitude: 35.96, longitude: 138.47 } as const;

const LOCATIONS = {
  exact: { effective: 'exact', point: POINT, place: MINAMIMAKI, domestic: true, timeZone: 'Asia/Tokyo' },
  'fuzzed-1km': { effective: 'fuzzed-1km', center: { latitude: 35.955, longitude: 138.481 }, radiusMeters: 1000, place: MINAMIMAKI, domestic: true, timeZone: 'Asia/Tokyo' },
  municipality: { effective: 'municipality', areaCode: '20305', point: { latitude: 35.97, longitude: 138.49 }, place: MINAMIMAKI, domestic: true, timeZone: 'Asia/Tokyo' },
  prefecture: { effective: 'prefecture', areaCode: '20', point: { latitude: 36.65, longitude: 138.18 }, place: { country: JAPAN, prefecture: NAGANO, municipality: null }, domestic: true, timeZone: 'Asia/Tokyo' },
  country: { effective: 'country', countryCode: 'JP', place: { country: JAPAN, prefecture: null, municipality: null }, domestic: true },
} as const satisfies Record<string, PublicLocation>;

/** 国外（インド）の正確な地点。時刻帯は GMT+5:30 */
const ABROAD: PublicLocation = {
  effective: 'exact',
  point: { latitude: 28.61, longitude: 77.21 },
  place: { country: { code: 'IN', ja: 'インド', en: 'India' }, prefecture: null, municipality: null },
  domestic: false,
  timeZone: 'Asia/Kolkata',
};

const WEATHER: WeatherView = { status: 'available', condition: 'clear', temperatureC: -2.5, humidityPercent: 40, windSpeedMs: 1.2, observedAt: '2027-01-10T11:00:00.000Z' };
const TARGET_DATE = '2027-01-10';

/** 出没の読み込みの成功。日の入りは UTC 07:52（日本時間 17:52） */
function riseSetOk(timeZone = 'Asia/Tokyo', sunSet: string | null = '2027-01-10T07:52:00Z', verified = true): LoadResult<RiseSetData> {
  return {
    ok: true,
    data: {
      date: TARGET_DATE,
      timeZone,
      sun: { rise: '2027-01-09T21:51:00Z', set: sunSet, aboveHorizonAtStart: false },
      moon: { rise: '2027-01-09T23:19:00Z', set: null, aboveHorizonAtStart: false },
      accuracy: { verified },
    },
  };
}

interface ViewInput {
  readonly public: PublicLocation;
  readonly weather?: WeatherView | null;
  readonly own?: { latitude: number; longitude: number; precision: PublicLocation['effective'] };
}

async function renderPlaceAndSky(input: ViewInput) {
  const location = {
    public: input.public,
    weather: input.weather === undefined ? (input.public.effective === 'country' ? null : WEATHER) : input.weather,
    ...(input.own === undefined ? {} : { own: input.own }),
  };
  const element: ReactElement = await PlaceAndSky({ location, targetDate: TARGET_DATE, mapConfig: CONFIG });
  return renderWithI18n(element, { locale: seams.locale === 'en' ? 'en' : 'ja' });
}

const section = () => screen.getByRole('region', { name: '場所と空のようす' });
const starChartLink = () => screen.queryByRole('link', { name: 'この場所の星図を見る' });
const starChartParams = () => new URLSearchParams((starChartLink()?.getAttribute('href') ?? '').split('?')[1] ?? '');

beforeEach(() => {
  seams.riseSet = riseSetOk();
  seams.locale = undefined;
});

afterEach(() => {
  vi.mocked(loadRiseSet).mockClear();
});

describe('PlaceAndSky：見出し、地図、地名の説明 (5.1, 5.3, 5.5, 5.6)', () => {
  it('見出し「場所と空のようす」の節に、地図と「{地名}（{公開精度}）」を出す', async () => {
    await renderPlaceAndSky({ public: LOCATIONS.municipality });
    const region = section();
    expect(within(region).getByRole('heading', { level: 2, name: '場所と空のようす' })).toBeTruthy();
    expect(within(region).getByText('長野県 南牧村（市区町村）')).toBeTruthy();
    const map = within(region).getByTestId('map');
    expect(map.getAttribute('data-mode')).toBe('public');
    expect(map.getAttribute('data-domestic')).toBe('true');
    expect(JSON.parse(map.getAttribute('data-subject') ?? '')).toEqual({ kind: 'area', shapeUrl: '/api/geo/areas/municipality/20305' });
    // 地図の説明（読み上げと、地図を出せないときの文字）は describeMap の文
    expect(map.textContent).toBe('長野県 南牧村（市区町村）を示す地図。長野県 南牧村の区域を塗って示しています。');
  });

  it('精度ごとに地図に示すもの（点、円、区域、国）を渡す (5.4)', async () => {
    const expected = {
      exact: { kind: 'point', point: POINT },
      'fuzzed-1km': { kind: 'circle', center: LOCATIONS['fuzzed-1km'].center, radiusMeters: 1000 },
      prefecture: { kind: 'area', shapeUrl: '/api/geo/areas/prefecture/20' },
      country: { kind: 'area', shapeUrl: '/api/geo/countries/JP' },
    } as const;
    for (const [precision, subject] of Object.entries(expected)) {
      const { unmount } = await renderPlaceAndSky({ public: LOCATIONS[precision as keyof typeof expected] });
      expect(JSON.parse(screen.getByTestId('map').getAttribute('data-subject') ?? '')).toEqual(subject);
      unmount();
    }
  });

  it('英語では地名と精度を英語で出す', async () => {
    seams.locale = 'en';
    await renderPlaceAndSky({ public: LOCATIONS.municipality });
    const region = screen.getByRole('region', { name: 'Place and Sky' });
    expect(within(region).getByText('南牧村, Nagano (City or town)')).toBeTruthy();
    expect(within(region).getByRole('link', { name: 'See the star chart for this place' })).toBeTruthy();
  });
});

describe('PlaceAndSky：本人の表示 (4.5, 4.6)', () => {
  it('本人（own がある）には地点の印つきの地図と「ほかの人には {地名}（{公開精度}）として表示されています」を出す', async () => {
    await renderPlaceAndSky({ public: LOCATIONS['fuzzed-1km'], own: { latitude: 35.9612, longitude: 138.4733, precision: 'fuzzed-1km' } });
    const map = screen.getByTestId('map');
    expect(map.getAttribute('data-mode')).toBe('owner');
    expect(JSON.parse(map.getAttribute('data-exact') ?? '')).toEqual({ latitude: 35.9612, longitude: 138.4733 });
    expect(map.textContent).toContain('あなたが指定した地点も印で示しています。');
    expect(screen.getByText('ほかの人には 長野県 南牧村（約 1 km の範囲）として表示されています')).toBeTruthy();
  });

  it('本人でない（own のキーがない）ときは公開の地図だけで、本人の注記を出さない', async () => {
    await renderPlaceAndSky({ public: LOCATIONS['fuzzed-1km'] });
    const map = screen.getByTestId('map');
    expect(map.getAttribute('data-mode')).toBe('public');
    expect(map.hasAttribute('data-exact')).toBe(false);
    expect(map.textContent).not.toContain('あなたが指定した地点');
    expect(screen.queryByText(/ほかの人には/)).toBeNull();
  });
});

describe('PlaceAndSky：精度ごとの出し分け (6.1, 6.2, 7.3, 8.1, 8.4)', () => {
  it.each(['exact', 'fuzzed-1km', 'municipality', 'prefecture'] as const)('「%s」では出没、天気、星図の導線を出す', async (precision) => {
    await renderPlaceAndSky({ public: LOCATIONS[precision] });
    const region = section();
    expect(within(region).getByRole('heading', { level: 3, name: '投稿地点の日月の出没' })).toBeTruthy();
    expect(within(region).getByText('日の出')).toBeTruthy();
    expect(within(region).getByRole('heading', { level: 3, name: '天気' })).toBeTruthy();
    expect(within(region).getByText('晴れ')).toBeTruthy();
    expect(starChartLink()).not.toBeNull();
  });

  it('出没は公開位置の点（円の中心、区域の代表点）で、対象日と時刻帯を渡して読む (6.1)', async () => {
    const points = {
      exact: POINT,
      'fuzzed-1km': LOCATIONS['fuzzed-1km'].center,
      municipality: LOCATIONS.municipality.point,
      prefecture: LOCATIONS.prefecture.point,
    } as const;
    for (const [precision, point] of Object.entries(points)) {
      vi.mocked(loadRiseSet).mockClear();
      const { unmount } = await renderPlaceAndSky({ public: LOCATIONS[precision as keyof typeof points] });
      expect(loadRiseSet).toHaveBeenCalledTimes(1);
      expect(loadRiseSet).toHaveBeenCalledWith({ date: TARGET_DATE, observer: { ...point, heightMeters: 0 }, timeZone: 'Asia/Tokyo' });
      unmount();
    }
  });

  it('「国」では出没を読まず、出没、天気、星図の導線を出さない。地図と地名は出す (6.2, 7.3, 8.4)', async () => {
    await renderPlaceAndSky({ public: LOCATIONS.country });
    const region = section();
    expect(loadRiseSet).not.toHaveBeenCalled();
    expect(within(region).queryByText('日の出')).toBeNull();
    expect(within(region).queryByRole('heading', { level: 3 })).toBeNull();
    expect(within(region).queryByText('晴れ')).toBeNull();
    expect(starChartLink()).toBeNull();
    expect(within(region).getByTestId('map')).toBeTruthy();
    expect(within(region).getByText('日本（国）')).toBeTruthy();
  });

  it('天気が取得中なら「天気を取得しています」を出す (7.7)', async () => {
    await renderPlaceAndSky({ public: LOCATIONS.exact, weather: { status: 'pending' } });
    expect(within(section()).getByRole('status').textContent).toBe('天気を取得しています');
  });
});

describe('PlaceAndSky：日月の出没 (6.3–6.6)', () => {
  it('4 つの項目を分まで出し、起こらない項目は「なし（この日は起こりません）」(6.4, 6.6)', async () => {
    await renderPlaceAndSky({ public: LOCATIONS.exact });
    const times = within(section()).getAllByRole('definition').map((item) => item.textContent);
    expect(times).toEqual(['06:51', '16:52', '08:19', 'なし（この日は起こりません）']);
  });

  it('照合の範囲の外なら、030 と同じ注記を出す (6.5)', async () => {
    seams.riseSet = riseSetOk('Asia/Tokyo', '2027-01-10T07:52:00Z', false);
    await renderPlaceAndSky({ public: LOCATIONS.exact });
    expect(within(section()).getByText(/国立天文台の資料で精度を確かめていない年/)).toBeTruthy();
  });

  it('照合の範囲の中なら注記を出さない', async () => {
    await renderPlaceAndSky({ public: LOCATIONS.exact });
    expect(within(section()).queryByText(/国立天文台の資料で精度を確かめていない年/)).toBeNull();
  });

  it('国外ではその場所の時刻帯で読み、時刻に UTC からのずれを添える (6.3)', async () => {
    seams.riseSet = riseSetOk('Asia/Kolkata');
    await renderPlaceAndSky({ public: ABROAD });
    expect(loadRiseSet).toHaveBeenCalledWith({ date: TARGET_DATE, observer: { latitude: 28.61, longitude: 77.21, heightMeters: 0 }, timeZone: 'Asia/Kolkata' });
    const times = within(section()).getAllByRole('definition').map((item) => item.textContent);
    expect(times[0]).toBe('03:21 (GMT+5:30)');
    expect(times[1]).toBe('13:22 (GMT+5:30)');
    expect(JSON.parse(screen.getByTestId('map').getAttribute('data-domestic') ?? '') as boolean).toBe(false);
  });

  it('出没を読めないときは節の中に読み込みの誤りを出し、地図、地名、天気、星図の導線は出す (6.1)', async () => {
    seams.riseSet = { ok: false, messageKey: 'error.fetch' };
    await renderPlaceAndSky({ public: LOCATIONS.exact });
    const region = section();
    expect(within(region).getByRole('alert').textContent).toBe('データを取得できませんでした。時間をおいてもう一度お試しください。');
    expect(within(region).queryByText('日の出')).toBeNull();
    expect(within(region).getByTestId('map')).toBeTruthy();
    expect(within(region).getByText('長野県 南牧村（正確な地点）')).toBeTruthy();
    expect(within(region).getByText('晴れ')).toBeTruthy();
    // 星図の日時は 21 時に戻す (8.3)
    expect(starChartParams().get('at')).toBe('2027-01-10T21:00');
  });
});

describe('PlaceAndSky：星図への導線 (8.1–8.3)', () => {
  it('公開位置の点と地名を地点に、日の入りの 1 時間後（日本時間）を日時にする (8.2)', async () => {
    await renderPlaceAndSky({ public: LOCATIONS.municipality });
    const params = starChartParams();
    expect(starChartLink()?.getAttribute('href')?.startsWith('/star-chart?')).toBe(true);
    expect(params.get('at')).toBe('2027-01-10T17:52');
    expect(params.get('lat')).toBe('35.97');
    expect(params.get('lon')).toBe('138.49');
    expect(params.get('name')).toBe('長野県 南牧村');
  });

  it('「約 1 km」では円の中心を地点にする (8.2)', async () => {
    await renderPlaceAndSky({ public: LOCATIONS['fuzzed-1km'] });
    expect(starChartParams().get('lat')).toBe('35.955');
    expect(starChartParams().get('lon')).toBe('138.481');
  });

  it('日の入りが起こらない日は、対象日のその場所の 21 時にする (8.3)', async () => {
    seams.riseSet = riseSetOk('Asia/Tokyo', null);
    await renderPlaceAndSky({ public: LOCATIONS.exact });
    expect(starChartParams().get('at')).toBe('2027-01-10T21:00');
  });

  it('国外で日の入りがない日は、その場所の 21 時を日本時間にする (8.3)', async () => {
    seams.riseSet = riseSetOk('Asia/Kolkata', null);
    await renderPlaceAndSky({ public: ABROAD });
    // インドの 21:00（GMT+5:30）は日本時間の翌日 00:30
    expect(starChartParams().get('at')).toBe('2027-01-11T00:30');
    expect(starChartParams().get('name')).toBe('インド');
  });

  it('地名は 40 文字までにする (8.2)', async () => {
    const longName = 'あいうえおかきくけこ'.repeat(5);
    await renderPlaceAndSky({ public: { ...LOCATIONS.exact, place: { ...MINAMIMAKI, municipality: longName } } });
    const name = starChartParams().get('name') ?? '';
    expect(Array.from(name)).toHaveLength(40);
    expect(name).toBe(`長野県 ${longName}`.slice(0, 40));
  });
});
