// 地図の部品（design.md「LeafletMap」）の部品のテスト (1.6, 1.7, 4.5, 4.6, 5.4–5.7)。
// Leaflet は jsdom で描けないので、leaflet-setup を呼び出しを記録する代わりの Leaflet に差し替える。
// 区域の形の取得（area-shape）も差し替え、形と縮尺と印を、代わりの Leaflet が受けた呼び出しで確かめる
import type { MapConfig } from './map-config';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../platform/i18n-client';
import { loadMessages } from '@menehune/i18n';
import { renderWithI18n } from '../../test/render';
import type { GeoJsonMultiPolygon } from './area-shape';

// ---- 代わりの Leaflet（呼び出しを記録する） ----
type Handler = (event: { latlng: FakeLatLng }) => void;
interface FakeLatLng {
  lat: number;
  lng: number;
  wrap(): FakeLatLng;
}
interface Layer {
  kind: 'marker' | 'circle' | 'geojson' | 'tile' | 'zoom';
  latlng?: [number, number];
  options: Record<string, unknown>;
  data?: unknown;
  handlers: Record<string, () => void>;
  onMap: boolean;
}
interface FakeMap {
  options: Record<string, unknown>;
  view: { center: [number, number]; zoom: number } | null;
  fitted: { bounds: unknown; options: Record<string, unknown> } | null;
  handlers: Record<string, Handler>;
  center: FakeLatLng;
  removed: boolean;
}

const latLng = (lat: number, lng: number): FakeLatLng => ({
  lat,
  lng,
  wrap: () => latLng(lat, ((((lng + 180) % 360) + 360) % 360) - 180),
});

function createFakeLeaflet() {
  const maps: FakeMap[] = [];
  const layers: Layer[] = [];
  const layer = (kind: Layer['kind'], options: Record<string, unknown>, extra: Partial<Layer> = {}) => {
    const entry: Layer = { kind, options, handlers: {}, onMap: false, ...extra };
    layers.push(entry);
    const api = {
      options,
      addTo: () => {
        entry.onMap = true;
        return api;
      },
      remove: () => {
        entry.onMap = false;
        return api;
      },
      on: (name: string, fn: () => void) => {
        entry.handlers[name] = fn;
        return api;
      },
      setLatLng: (value: [number, number]) => {
        entry.latlng = value;
        return api;
      },
      getBounds: () => ({ boundsOf: entry.data }),
    };
    return api;
  };
  const L = {
    map: (_container: HTMLElement, options: Record<string, unknown>) => {
      const map: FakeMap = { options, view: null, fitted: null, handlers: {}, center: latLng(35.5, 139.5), removed: false };
      maps.push(map);
      const api = {
        setView: (center: [number, number], zoom: number) => {
          map.view = { center, zoom };
          return api;
        },
        fitBounds: (bounds: unknown, opts: Record<string, unknown>) => {
          map.fitted = { bounds, options: opts };
          return api;
        },
        on: (name: string, fn: Handler) => {
          map.handlers[name] = fn;
          return api;
        },
        getCenter: () => map.center,
        getZoom: () => map.view?.zoom ?? 0,
        setMaxZoom: (zoom: number) => {
          map.options['maxZoom'] = zoom;
          if (map.view !== null && map.view.zoom > zoom) map.view = { ...map.view, zoom };
          return api;
        },
        remove: () => {
          map.removed = true;
          return api;
        },
      };
      return api;
    },
    tileLayer: (url: string, options: Record<string, unknown>) => layer('tile', { url, ...options }),
    marker: (latlng: [number, number], options: Record<string, unknown> = {}) => layer('marker', options, { latlng }),
    circle: (latlng: [number, number], options: Record<string, unknown>) => layer('circle', options, { latlng }),
    geoJSON: (data: unknown, options: Record<string, unknown>) => layer('geojson', options, { data }),
    control: { zoom: (options: Record<string, unknown>) => layer('zoom', options) },
  };
  return { L, maps, layers };
}

type FakeLeaflet = ReturnType<typeof createFakeLeaflet>;
const state = vi.hoisted(() => ({
  fake: null as unknown,
  /** 読み込みを止めておく（読む前の表示を確かめる） */
  hold: null as Promise<void> | null,
  setupCalls: 0,
  /** 読み込みを失敗させる */
  fail: false,
}));

vi.mock('./leaflet-setup', () => ({
  setupLeaflet: async () => {
    state.setupCalls += 1;
    if (state.hold !== null) await state.hold;
    if (state.fail) throw new Error('chunk load failed');
    return (state.fake as FakeLeaflet).L;
  },
}));

const fetchShapeMock = vi.hoisted(() => vi.fn<(url: string, signal: AbortSignal) => Promise<GeoJsonMultiPolygon | null>>());
vi.mock('./area-shape', () => ({ fetchAreaShape: fetchShapeMock }));

const { LeafletMap } = await import('./LeafletMap');

let fake: FakeLeaflet;
beforeEach(() => {
  fake = createFakeLeaflet();
  state.fake = fake;
  state.hold = null;
  state.setupCalls = 0;
  state.fail = false;
});
afterEach(() => {
  fetchShapeMock.mockReset();
});

const config: MapConfig = {
  tileUrl: 'https://tiles.example/{z}/{x}/{y}.png',
  attribution: '地理院タイル',
  attributionUrl: 'https://maps.gsi.go.jp/development/ichiran.html',
  maxZoom: 18,
  maxZoomAbroad: 8,
};

const SHAPE: GeoJsonMultiPolygon = {
  type: 'MultiPolygon',
  coordinates: [
    [
      [
        [138.4, 35.9],
        [138.6, 35.9],
        [138.6, 36.0],
        [138.4, 35.9],
      ],
    ],
  ],
};

const DESCRIPTION = '長野県 南牧村（市区町村）を示す地図。長野県 南牧村の区域を塗って示しています。';
const POINT = { latitude: 35.681236, longitude: 139.767125 };
const EXACT = { latitude: 35.9123, longitude: 138.4567 };
const PICKER_LABEL = loadMessages('ja')['location.map.label'];

const map = () => {
  const [first] = fake.maps;
  if (first === undefined) throw new Error('the map has not been created');
  return first;
};
const layersOf = (kind: Layer['kind']) => fake.layers.filter((entry) => entry.kind === kind && entry.onMap);
const loaded = () => waitFor(() => expect(fake.maps).toHaveLength(1));
const descriptionOf = () => screen.getByText(DESCRIPTION);
/** 地図の画像の事象を、Leaflet と同じ順（loading → 各画像の tileload／tileerror → 全部が済んだら load）で起こす */
const fireTiles = (...events: readonly ('loading' | 'tileload' | 'tileerror' | 'load')[]) => {
  for (const name of events) act(() => tile().handlers[name]?.());
};
const tile = () => {
  const [entry] = layersOf('tile');
  if (entry === undefined) throw new Error('the tile layer has not been added');
  return entry;
};

describe('LeafletMap（公開の表示）', () => {
  it('「正確な地点」は地点の印を街路が見える縮尺（z16）で出す (5.4)', async () => {
    renderWithI18n(<LeafletMap mode="public" subject={{ kind: 'point', point: POINT }} domestic description={DESCRIPTION} config={config} />);
    await loaded();
    expect(map().view).toEqual({ center: [POINT.latitude, POINT.longitude], zoom: 16 });
    expect(map().options['maxZoom']).toBe(18);
    expect(layersOf('marker').map((entry) => entry.latlng)).toEqual([[POINT.latitude, POINT.longitude]]);
    expect(layersOf('circle')).toHaveLength(0);
  });

  it('「約 1 km」は円を z14 で出し、地点の印を出さない (4.6, 5.4)', async () => {
    renderWithI18n(
      <LeafletMap mode="public" subject={{ kind: 'circle', center: POINT, radiusMeters: 1000 }} domestic description={DESCRIPTION} config={config} />,
    );
    await loaded();
    expect(map().view).toEqual({ center: [POINT.latitude, POINT.longitude], zoom: 14 });
    const [circle] = layersOf('circle');
    expect(circle?.latlng).toEqual([POINT.latitude, POINT.longitude]);
    expect(circle?.options['radius']).toBe(1000);
    expect(layersOf('marker')).toHaveLength(0);
  });

  it('区域は形を読んで塗り、形の範囲に合わせる。地点の印は出さない (4.6, 5.4)', async () => {
    fetchShapeMock.mockResolvedValue(SHAPE);
    const shapeUrl = '/api/geo/areas/municipality/20304';
    renderWithI18n(<LeafletMap mode="public" subject={{ kind: 'area', shapeUrl }} domestic description={DESCRIPTION} config={config} />);
    await waitFor(() => expect(layersOf('geojson')).toHaveLength(1));
    expect(fetchShapeMock).toHaveBeenCalledWith(shapeUrl, expect.any(AbortSignal));
    expect(layersOf('geojson')[0]?.data).toEqual(SHAPE);
    expect(map().fitted).toEqual({ bounds: { boundsOf: SHAPE }, options: { maxZoom: 18 } });
    expect(layersOf('marker')).toHaveLength(0);
    // 塗りの形（SVG の path）に、見た目のクラスとは別の目印 data-map-shape="area" を付ける（E2E が形を見分ける）
    const onEachFeature = layersOf('geojson')[0]?.options['onEachFeature'] as
      | ((feature: unknown, layer: { on(name: string, fn: () => void): unknown; getElement(): Element | undefined }) => void)
      | undefined;
    expect(onEachFeature).toBeTypeOf('function');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    const handlers: Record<string, () => void> = {};
    onEachFeature?.(SHAPE, { on: (name, fn) => (handlers[name] = fn), getElement: () => path });
    handlers['add']?.();
    expect(path.getAttribute('data-map-shape')).toBe('area');
    // 形が出たら、説明文は読み上げだけに残す
    expect(descriptionOf()).toHaveProperty('className', expect.stringContaining('visually-hidden'));
  });

  it('国外では最大の縮尺を国外の上限にする (5.4)', async () => {
    renderWithI18n(<LeafletMap mode="public" subject={{ kind: 'point', point: POINT }} domestic={false} description={DESCRIPTION} config={config} />);
    await loaded();
    expect(map().options['maxZoom']).toBe(8);
    expect(map().view?.zoom).toBe(8);
  });

  it('国外の国の形も、国外の上限を超えて寄せない (5.4)', async () => {
    fetchShapeMock.mockResolvedValue(SHAPE);
    renderWithI18n(
      <LeafletMap mode="public" subject={{ kind: 'area', shapeUrl: '/api/geo/countries/KR' }} domestic={false} description={DESCRIPTION} config={config} />,
    );
    await waitFor(() => expect(map().fitted).not.toBeNull());
    expect(map().fitted?.options).toEqual({ maxZoom: 8 });
  });

  it('形を読めなければ、説明文を文字で出す (5.6)', async () => {
    fetchShapeMock.mockResolvedValue(null);
    renderWithI18n(
      <LeafletMap mode="public" subject={{ kind: 'area', shapeUrl: '/api/geo/areas/prefecture/20' }} domestic description={DESCRIPTION} config={config} />,
    );
    await waitFor(() => expect(fetchShapeMock).toHaveBeenCalled());
    await act(async () => {});
    expect(layersOf('geojson')).toHaveLength(0);
    expect(descriptionOf().className).not.toContain('visually-hidden');
  });
});

describe('LeafletMap（本人の表示）', () => {
  it('円に加えて、地点の印を出す (4.5)', async () => {
    renderWithI18n(
      <LeafletMap
        mode="owner"
        subject={{ kind: 'circle', center: POINT, radiusMeters: 1000 }}
        exact={EXACT}
        domestic
        description={DESCRIPTION}
        config={config}
      />,
    );
    await loaded();
    expect(layersOf('circle')).toHaveLength(1);
    expect(layersOf('marker').map((entry) => entry.latlng)).toEqual([[EXACT.latitude, EXACT.longitude]]);
  });

  it('区域の塗りに加えて、地点の印を出す (4.5)', async () => {
    fetchShapeMock.mockResolvedValue(SHAPE);
    renderWithI18n(
      <LeafletMap
        mode="owner"
        subject={{ kind: 'area', shapeUrl: '/api/geo/areas/municipality/20304' }}
        exact={EXACT}
        domestic
        description={DESCRIPTION}
        config={config}
      />,
    );
    await waitFor(() => expect(layersOf('geojson')).toHaveLength(1));
    expect(layersOf('marker').map((entry) => entry.latlng)).toEqual([[EXACT.latitude, EXACT.longitude]]);
  });

  it('「正確な地点」では印を重ねて 2 つ出さない (4.5)', async () => {
    renderWithI18n(
      <LeafletMap mode="owner" subject={{ kind: 'point', point: EXACT }} exact={EXACT} domestic description={DESCRIPTION} config={config} />,
    );
    await loaded();
    expect(layersOf('marker')).toHaveLength(1);
  });
});

describe('LeafletMap（入力の使い方）', () => {
  const LABEL = loadMessages('ja')['location.map.label'];

  it('クリックした場所を地点として渡す（小数 6 桁、経度は ±180 に収める） (1.6)', async () => {
    const onPick = vi.fn();
    renderWithI18n(<LeafletMap mode="picker" point={null} onPick={onPick} label={LABEL} config={config} />);
    await loaded();
    expect(map().options['keyboard']).not.toBe(false);
    expect(map().options['scrollWheelZoom']).not.toBe(false);
    act(() => map().handlers['click']?.({ latlng: latLng(35.12345678, 139.98765432 + 360) }));
    expect(onPick).toHaveBeenCalledWith({ latitude: 35.123457, longitude: 139.987654 });
  });

  it('地図の外のボタンで、地図の中心を地点として渡す。中心には十字の印を出す (1.7)', async () => {
    const onPick = vi.fn();
    const { container } = renderWithI18n(<LeafletMap mode="picker" point={null} onPick={onPick} label={LABEL} config={config} />);
    const button = screen.getByRole('button', { name: '地図の中心を地点にする' });
    await loaded();
    await waitFor(() => expect(button).toHaveProperty('disabled', false));
    map().center = latLng(36.1, 138.2);
    fireEvent.click(button);
    expect(onPick).toHaveBeenCalledWith({ latitude: 36.1, longitude: 138.2 });
    expect(container.querySelector('[data-crosshair]')?.getAttribute('aria-hidden')).toBe('true');
    // 地図はキーボードで動かせる（Leaflet の既定）。名前は入力の説明
    expect(screen.getByRole('group', { name: LABEL })).toBeTruthy();
  });

  it('置いた地点に印を出し、外から変わった地点へ地図を動かす (1.6)', async () => {
    const onPick = vi.fn();
    const { rerender } = renderWithI18n(<LeafletMap mode="picker" point={POINT} onPick={onPick} label={LABEL} config={config} />);
    await loaded();
    expect(map().view).toEqual({ center: [POINT.latitude, POINT.longitude], zoom: 16 });
    expect(layersOf('marker').map((entry) => entry.latlng)).toEqual([[POINT.latitude, POINT.longitude]]);
    rerender(<LeafletMap mode="picker" point={EXACT} onPick={onPick} label={LABEL} config={config} />);
    await waitFor(() => expect(layersOf('marker').map((entry) => entry.latlng)).toEqual([[EXACT.latitude, EXACT.longitude]]));
    expect(map().view?.center).toEqual([EXACT.latitude, EXACT.longitude]);
  });

  it('国外と分かったら（domestic=false）、地図を作り直さずに最大の縮尺を国外の上限にし、国内に戻れば戻す (5.4)', async () => {
    const onPick = vi.fn();
    const { rerender } = renderWithI18n(<LeafletMap mode="picker" point={POINT} onPick={onPick} label={LABEL} config={config} />);
    await loaded();
    // 渡さなければ国内
    expect(map().options['maxZoom']).toBe(18);
    expect(tile().options['maxZoom']).toBe(18);
    rerender(<LeafletMap mode="picker" point={POINT} domestic={false} onPick={onPick} label={LABEL} config={config} />);
    await waitFor(() => expect(map().options['maxZoom']).toBe(8));
    expect(tile().options['maxZoom']).toBe(8);
    expect(map().view?.zoom).toBe(8);
    expect(fake.maps).toHaveLength(1);
    rerender(<LeafletMap mode="picker" point={POINT} domestic onPick={onPick} label={LABEL} config={config} />);
    await waitFor(() => expect(map().options['maxZoom']).toBe(18));
    expect(tile().options['maxZoom']).toBe(18);
    expect(fake.maps).toHaveLength(1);
  });

  it('初めから国外なら（domestic=false）、国外の上限で地図を作る (5.4)', async () => {
    renderWithI18n(<LeafletMap mode="picker" point={POINT} domestic={false} onPick={vi.fn()} label={LABEL} config={config} />);
    await loaded();
    expect(map().options['maxZoom']).toBe(8);
    expect(map().view?.zoom).toBe(8);
  });
});

describe('LeafletMap（読む前、スクリプトなし、失敗、出典）', () => {
  it('スクリプトが動かないとき（サーバの HTML）は説明文を文字で出し、Leaflet を読まない (5.6)', () => {
    const html = renderToString(
      <I18nProvider locale="ja" messages={loadMessages('ja')}>
        <LeafletMap mode="public" subject={{ kind: 'point', point: POINT }} domestic description={DESCRIPTION} config={config} />
      </I18nProvider>,
    );
    expect(html).toContain(DESCRIPTION);
    expect(html).not.toContain('visually-hidden');
    expect(state.setupCalls).toBe(0);
  });

  it('読む前は説明文を文字で出し、読んだら読み上げだけに残す (5.5, 5.6)', async () => {
    let release = () => {};
    state.hold = new Promise<void>((resolve) => (release = resolve));
    renderWithI18n(<LeafletMap mode="public" subject={{ kind: 'point', point: POINT }} domestic description={DESCRIPTION} config={config} />);
    expect(descriptionOf().className).not.toContain('visually-hidden');
    release();
    await loaded();
    await waitFor(() => expect(descriptionOf().className).toContain('visually-hidden'));
  });

  it('地図の画像を読めないときは、説明文を文字で出す (5.6)', async () => {
    renderWithI18n(<LeafletMap mode="public" subject={{ kind: 'point', point: POINT }} domestic description={DESCRIPTION} config={config} />);
    await loaded();
    expect(tile().options['url']).toBe(config.tileUrl);
    fireTiles('loading', 'tileerror', 'tileerror', 'load');
    expect(descriptionOf().className).not.toContain('visually-hidden');
  });

  it('右下に地図の出典と出典の一覧へのリンクを出し、Leaflet の出典の欄は使わない (5.7)', async () => {
    renderWithI18n(<LeafletMap mode="public" subject={{ kind: 'point', point: POINT }} domestic description={DESCRIPTION} config={config} />);
    expect(screen.getByRole('link', { name: '地理院タイル' }).getAttribute('href')).toBe(config.attributionUrl);
    expect(screen.getByRole('link', { name: '出典の一覧' }).getAttribute('href')).toBe('/attribution');
    await loaded();
    expect(map().options['attributionControl']).toBe(false);
  });

  it('拡大と縮小のボタンの名前は辞書の文言にする（Leaflet の英語の既定は使わない） (5.7)', async () => {
    const messages = loadMessages('ja');
    renderWithI18n(<LeafletMap mode="public" subject={{ kind: 'point', point: POINT }} domestic description={DESCRIPTION} config={config} />);
    await loaded();
    expect(map().options['zoomControl']).toBe(false);
    const [zoom] = layersOf('zoom');
    expect(zoom?.options).toMatchObject({ zoomInTitle: messages['map.zoom-in'], zoomOutTitle: messages['map.zoom-out'] });
  });

  it('表示の地図はホイールでの拡大を止め（ページのスクロールを奪わない）、入力の地図は止めない', async () => {
    renderWithI18n(<LeafletMap mode="public" subject={{ kind: 'point', point: POINT }} domestic description={DESCRIPTION} config={config} />);
    await loaded();
    expect(map().options['scrollWheelZoom']).toBe(false);
  });

  it('一部の地図の画像が読めなくても、読めた画像があれば地図を残す (5.6)', async () => {
    renderWithI18n(<LeafletMap mode="public" subject={{ kind: 'point', point: POINT }} domestic description={DESCRIPTION} config={config} />);
    await loaded();
    await waitFor(() => expect(descriptionOf().className).toContain('visually-hidden'));
    fireTiles('loading', 'tileload', 'tileerror', 'load');
    expect(descriptionOf().className).toContain('visually-hidden');
  });

  it('先に 404 が返り、あとから画像が読めても、地図を消さない（失敗は読み込みの 1 回分が済んでから決める） (5.6)', async () => {
    renderWithI18n(<LeafletMap mode="public" subject={{ kind: 'point', point: POINT }} domestic description={DESCRIPTION} config={config} />);
    await loaded();
    fireTiles('loading', 'tileerror');
    expect(descriptionOf().className).toContain('visually-hidden');
    fireTiles('tileload', 'load');
    expect(descriptionOf().className).toContain('visually-hidden');
  });

  it('表示の地図も、画像が読めなくなったあとに読めたら地図に戻る (5.6)', async () => {
    renderWithI18n(<LeafletMap mode="public" subject={{ kind: 'point', point: POINT }} domestic description={DESCRIPTION} config={config} />);
    await loaded();
    fireTiles('loading', 'tileerror', 'load');
    expect(descriptionOf().getAttribute('data-state')).toBe('unavailable');
    fireTiles('loading', 'tileload', 'load');
    expect(descriptionOf().className).toContain('visually-hidden');
  });

  it('区域の形を読めないときは、地図の画像が読めても説明文のままにする (5.6)', async () => {
    fetchShapeMock.mockResolvedValue(null);
    renderWithI18n(
      <LeafletMap mode="public" subject={{ kind: 'area', shapeUrl: '/api/geo/areas/prefecture/20' }} domestic description={DESCRIPTION} config={config} />,
    );
    await waitFor(() => expect(descriptionOf().getAttribute('data-state')).toBe('unavailable'));
    fireTiles('loading', 'tileload', 'load');
    expect(descriptionOf().getAttribute('data-state')).toBe('unavailable');
  });

  it('地図の画像が 1 枚も読めないときは、説明文を地図の代わりに（不透明な背景で）出す (5.6)', async () => {
    renderWithI18n(<LeafletMap mode="public" subject={{ kind: 'point', point: POINT }} domestic description={DESCRIPTION} config={config} />);
    await loaded();
    fireTiles('loading', 'tileerror', 'load');
    expect(descriptionOf().getAttribute('data-state')).toBe('unavailable');
  });

  it('入力の地図は、画像が読めなくなったあとに読めたら地図に戻る (5.6)', async () => {
    renderWithI18n(<LeafletMap mode="picker" point={null} onPick={vi.fn()} label={PICKER_LABEL} config={config} />);
    await loaded();
    fireTiles('loading', 'tileerror', 'load');
    expect(screen.getByText(PICKER_LABEL).getAttribute('data-state')).toBe('unavailable');
    fireTiles('loading', 'tileload');
    expect(screen.queryByText(PICKER_LABEL)).toBeNull();
  });

  it('Leaflet を読めないときは、中心のボタンを押せないままにする', async () => {
    state.fail = true;
    renderWithI18n(<LeafletMap mode="picker" point={null} onPick={vi.fn()} label={PICKER_LABEL} config={config} />);
    await waitFor(() => expect(screen.getByText(PICKER_LABEL).getAttribute('data-state')).toBe('unavailable'));
    expect(screen.getByRole('button', { name: '地図の中心を地点にする' })).toHaveProperty('disabled', true);
  });

  it('外すと地図を片付ける', async () => {
    const { unmount } = renderWithI18n(
      <LeafletMap mode="public" subject={{ kind: 'point', point: POINT }} domestic description={DESCRIPTION} config={config} />,
    );
    await loaded();
    unmount();
    expect(map().removed).toBe(true);
  });
});
