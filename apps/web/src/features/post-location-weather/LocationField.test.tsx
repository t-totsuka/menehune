// フォームの位置の欄（design.md「LocationField / PrecisionField」の LocationField）の部品のテスト
// (1.1–1.9, 1.11, 2.2–2.5, 13.3, 13.4)。
// 地図（LeafletMap）は jsdom で描けないので、受けた props を記録し、地点を置くボタンだけを出す代わりの部品に差し替える。
// 地点の確かめの呼び出し（previewLocation）も差し替え、待つ時間は偽のタイマーで進める
import type { LatLon } from '@menehune/shared';
import type { MessageKey } from '@menehune/i18n';
import { act, fireEvent, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithI18n } from '../../test/render';
import type { PreviewOutcome } from './client-api';
import type { LocationFieldValue } from './location-form-value';
import { initialLocationValue } from './location-form-value';
import type { MapConfig } from './map-config';

interface PickerProps {
  readonly mode: 'picker';
  readonly point: LatLon | null;
  readonly domestic?: boolean;
  readonly onPick: (point: LatLon) => void;
  readonly label: string;
}

const PICKED = { latitude: 35.9123, longitude: 138.4567 };
const mapState = vi.hoisted(() => ({ props: null as PickerProps | null, picked: { latitude: 0, longitude: 0 } }));

vi.mock('./LeafletMap', () => ({
  LeafletMap: (props: PickerProps) => {
    mapState.props = props;
    return (
      <div data-testid="map" role="group" aria-label={props.label}>
        <button type="button" onClick={() => props.onPick(mapState.picked)}>
          fake-pick
        </button>
      </div>
    );
  },
}));

const previewMock = vi.hoisted(() => vi.fn<(input: unknown, signal?: AbortSignal) => Promise<PreviewOutcome>>());
vi.mock('./client-api', () => ({ previewLocation: previewMock }));

const { LocationField } = await import('./LocationField');

const config: MapConfig = {
  tileUrl: 'https://tiles.example/{z}/{x}/{y}.png',
  attribution: '地理院タイル',
  attributionUrl: 'https://maps.gsi.go.jp/development/ichiran.html',
  maxZoom: 18,
  maxZoomAbroad: 8,
};

const MINAMIMAKI: PreviewOutcome = {
  ok: true,
  value: {
    place: { country: { code: 'JP', ja: '日本', en: 'Japan' }, prefecture: { code: '20', ja: '長野県' }, municipality: '南牧村' },
    effective: 'municipality',
    abroad: false,
  },
};
const SEOUL: PreviewOutcome = {
  ok: true,
  value: { place: { country: { code: 'KR', ja: '大韓民国', en: 'South Korea' }, prefecture: null, municipality: null }, effective: 'country', abroad: true },
};

let latest: LocationFieldValue | null = null;
function Harness({ initial, error = null }: { readonly initial: LocationFieldValue; readonly error?: MessageKey | null }) {
  const [value, setValue] = useState(initial);
  latest = value;
  return (
    <LocationField
      value={value}
      onChange={(next) => {
        latest = next;
        setValue(next);
      }}
      error={error}
      idPrefix="post-location"
      mapConfig={config}
    />
  );
}

const getCurrentPosition = vi.fn<(success: PositionCallback, failure?: PositionErrorCallback | null, options?: PositionOptions) => void>();

beforeEach(() => {
  vi.useFakeTimers();
  mapState.props = null;
  mapState.picked = PICKED;
  latest = null;
  previewMock.mockReset();
  previewMock.mockResolvedValue(MINAMIMAKI);
  getCurrentPosition.mockReset();
  Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition }, configurable: true });
});
afterEach(() => {
  vi.useRealTimers();
});

const checkbox = () => screen.getByRole('checkbox', { name: '投稿に位置情報を付ける' });
const pick = () => fireEvent.click(screen.getByRole('button', { name: 'fake-pick' }));
/** 確かめの待ち時間を過ぎさせ、応答の Promise を済ませる */
const settle = async (ms = 400) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};
const liveRegion = () => {
  const region = document.querySelector('[role="status"]');
  if (region === null) throw new Error('live region not found');
  return region;
};

describe('LocationField（オンとオフ、初期値）', () => {
  it('作成の初期値はオフで、オフのあいだは地図、現在地、精度を出さない (1.1, 1.2)', () => {
    renderWithI18n(<Harness initial={initialLocationValue('prefecture')} />);
    expect(checkbox()).toHaveProperty('checked', false);
    expect(screen.queryByTestId('map')).toBeNull();
    expect(screen.queryByRole('button', { name: '現在地を使う' })).toBeNull();
    expect(document.querySelector('summary')).toBeNull();
  });

  it('オンにすると地図、「現在地を使う」、公開精度（会員の既定）、公開の説明を出す (1.3, 2.2)', () => {
    renderWithI18n(<Harness initial={initialLocationValue('prefecture')} />);
    fireEvent.click(checkbox());
    expect(latest).toEqual({ enabled: true, point: null, precision: 'prefecture' });
    expect(screen.getByTestId('map')).toBeTruthy();
    expect(mapState.props?.point).toBeNull();
    expect(mapState.props?.label).toBe(screen.getByRole('group', { name: /地点を選ぶ地図/ }).getAttribute('aria-label'));
    expect(screen.getByRole('button', { name: '現在地を使う' })).toBeTruthy();
    expect(document.querySelector('summary')?.textContent).toBe('位置の公開精度：都道府県');
    expect(screen.getByText('ほかの人には、下で選んだ精度でだけ位置が公開されます。')).toBeTruthy();
    expect(liveRegion().textContent).toBe('地点はまだ指定されていません。');
    // 地点は自動で得ない (1.8)
    expect(getCurrentPosition).not.toHaveBeenCalled();
    expect(previewMock).not.toHaveBeenCalled();
  });

  it('編集の初期値は、オンで保存した地点を地図に示し、保存した精度を選んだ状態にする (1.11)', async () => {
    renderWithI18n(<Harness initial={initialLocationValue('municipality', { ...PICKED, precision: 'fuzzed-1km' })} />);
    expect(checkbox()).toHaveProperty('checked', true);
    expect(mapState.props?.point).toEqual(PICKED);
    expect(document.querySelector('summary')?.textContent).toBe('位置の公開精度：約 1 km の範囲');
    expect(screen.getByRole('radio', { name: '約 1 km の範囲', hidden: true })).toHaveProperty('checked', true);
    await settle();
    expect(previewMock).toHaveBeenCalledWith({ ...PICKED, precision: 'fuzzed-1km' }, expect.any(AbortSignal));
  });

  it('オフにすると、地点を保ったまま欄を閉じる（送る値は toLocationInput が位置なしにする） (1.10)', () => {
    renderWithI18n(<Harness initial={initialLocationValue('municipality', { ...PICKED, precision: 'exact' })} />);
    fireEvent.click(checkbox());
    expect(latest?.enabled).toBe(false);
    expect(screen.queryByTestId('map')).toBeNull();
  });
});

describe('LocationField（地点の指定）', () => {
  it('地図で置いた地点を値にする (1.6)', () => {
    renderWithI18n(<Harness initial={{ enabled: true, point: null, precision: 'municipality' }} />);
    pick();
    expect(latest).toEqual({ enabled: true, point: PICKED, precision: 'municipality' });
    expect(mapState.props?.point).toEqual(PICKED);
  });

  it('「現在地を使う」を押したときだけ位置情報を求め、得た地点を（小数 6 桁で）値にする (1.4, 1.8)', async () => {
    renderWithI18n(<Harness initial={{ enabled: true, point: null, precision: 'municipality' }} />);
    expect(getCurrentPosition).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '現在地を使う' }));
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(getCurrentPosition.mock.calls[0]?.[2]).toMatchObject({ enableHighAccuracy: true, timeout: 10_000 });
    expect(screen.getByText('現在地を取得しています…')).toBeTruthy();
    const success = getCurrentPosition.mock.calls[0]?.[0];
    act(() => success?.({ coords: { latitude: 35.12345678, longitude: 139.98765432 } } as GeolocationPosition));
    expect(latest?.point).toEqual({ latitude: 35.123457, longitude: 139.987654 });
    // 地点が変わったことと地名を読み上げる (13.4)
    await settle();
    expect(liveRegion().textContent).toBe('地点を 長野県 南牧村 に置きました');
  });

  it('現在地を得られなければ、欄の下に出し、それまでの地点を変えない (1.5)', () => {
    renderWithI18n(<Harness initial={{ enabled: true, point: PICKED, precision: 'municipality' }} />);
    fireEvent.click(screen.getByRole('button', { name: '現在地を使う' }));
    const failure = getCurrentPosition.mock.calls[0]?.[1];
    act(() => failure?.({ code: 1, message: 'denied' } as GeolocationPositionError));
    expect(screen.getByText('現在地を取得できませんでした。地点は変わっていません。')).toBeTruthy();
    expect(latest?.point).toEqual(PICKED);
    expect(mapState.props?.point).toEqual(PICKED);
  });

  it('ブラウザに位置情報の機能がなければ、得られなかったことを出す (1.5)', () => {
    Object.defineProperty(navigator, 'geolocation', { value: undefined, configurable: true });
    renderWithI18n(<Harness initial={{ enabled: true, point: null, precision: 'municipality' }} />);
    fireEvent.click(screen.getByRole('button', { name: '現在地を使う' }));
    expect(screen.getByText('現在地を取得できませんでした。地点は変わっていません。')).toBeTruthy();
    expect(latest?.point).toBeNull();
  });
});

describe('LocationField（地点の確かめ）', () => {
  it('地点が変わったら少し待って確かめ、地名を読み上げの領域に出す (13.4)', async () => {
    renderWithI18n(<Harness initial={{ enabled: true, point: null, precision: 'municipality' }} />);
    pick();
    await settle(399);
    expect(previewMock).not.toHaveBeenCalled();
    expect(liveRegion().textContent).toBe('地点を確かめています…');
    await settle(1);
    expect(previewMock).toHaveBeenCalledTimes(1);
    expect(previewMock).toHaveBeenCalledWith({ ...PICKED, precision: 'municipality' }, expect.any(AbortSignal));
    expect(liveRegion().textContent).toBe('地点を 長野県 南牧村 に置きました');
  });

  it('続けて変わったら、最後の地点と精度だけを確かめる', async () => {
    renderWithI18n(<Harness initial={{ enabled: true, point: PICKED, precision: 'municipality' }} />);
    await settle(200);
    fireEvent.click(screen.getByRole('radio', { name: '都道府県', hidden: true }));
    await settle();
    expect(previewMock).toHaveBeenCalledTimes(1);
    expect(previewMock).toHaveBeenCalledWith({ ...PICKED, precision: 'prefecture' }, expect.any(AbortSignal));
  });

  it('国外なら、国として公開する注記を出し、地図に国外を伝える (2.5, 5.4)', async () => {
    previewMock.mockResolvedValue(SEOUL);
    renderWithI18n(<Harness initial={{ enabled: true, point: null, precision: 'municipality' }} />);
    expect(mapState.props?.domestic).not.toBe(false);
    pick();
    await settle();
    expect(screen.getByText('国外の地点では、「市区町村」か「都道府県」を選んでも、「国」として公開します。')).toBeTruthy();
    expect(mapState.props?.domestic).toBe(false);
    expect(liveRegion().textContent).toBe('地点を 大韓民国 に置きました');
  });

  it('国内なら注記を出さない (2.5)', async () => {
    renderWithI18n(<Harness initial={{ enabled: true, point: null, precision: 'municipality' }} />);
    pick();
    await settle();
    expect(screen.queryByText(/国外の地点では/)).toBeNull();
    expect(mapState.props?.domestic).not.toBe(false);
  });

  it('陸から遠ければ、欄の誤りにして読み上げでも欄の誤りとわかるようにする (1.14, 13.3)', async () => {
    previewMock.mockResolvedValue({ ok: false, kind: 'field', messageKey: 'location.error.far-from-land' });
    renderWithI18n(<Harness initial={{ enabled: true, point: null, precision: 'municipality' }} />);
    pick();
    await settle();
    const message = screen.getByText('陸から遠すぎる地点です。陸の近くの地点を指定してください。');
    const group = screen.getByRole('group', { name: '投稿に位置情報を付ける' });
    expect(group.getAttribute('aria-invalid')).toBe('true');
    expect(group.getAttribute('aria-describedby')?.split(' ')).toContain(message.id);
    expect(liveRegion().textContent).not.toContain('置きました');
  });

  it('確かめられないとき（503 など）は、その旨を出し、欄の誤りにはしない', async () => {
    previewMock.mockResolvedValue({ ok: false, kind: 'message', messageKey: 'error.unavailable' });
    renderWithI18n(<Harness initial={{ enabled: true, point: null, precision: 'municipality' }} />);
    pick();
    await settle();
    expect(screen.getByRole('group', { name: '投稿に位置情報を付ける' }).getAttribute('aria-invalid')).toBeNull();
    expect(liveRegion().textContent).not.toBe('');
    expect(liveRegion().textContent).not.toContain('置きました');
  });
});

describe('LocationField（フォームの誤り）', () => {
  it('地点なしの誤りを欄の近くに出し、欄とチェックボックスに結び付ける (1.9, 13.3)', () => {
    renderWithI18n(<Harness initial={{ enabled: true, point: null, precision: 'municipality' }} error="location.error.point-required" />);
    const message = screen.getByText('地点を指定してください。地図をクリックするか、「現在地を使う」を押してください。');
    expect(message.id).toBe('post-location-error');
    const group = screen.getByRole('group', { name: '投稿に位置情報を付ける' });
    expect(group.getAttribute('aria-invalid')).toBe('true');
    expect(group.getAttribute('aria-describedby')?.split(' ')).toContain(message.id);
    expect(checkbox().getAttribute('aria-describedby')?.split(' ')).toContain(message.id);
    expect(checkbox().id).toBe('post-location');
  });

  it('精度の誤りは公開精度の折りたたみを開いて、そこに出す (2.4, 13.3)', () => {
    renderWithI18n(<Harness initial={{ enabled: true, point: PICKED, precision: 'municipality' }} error="location.error.precision-invalid" />);
    const details = document.querySelector('details');
    expect(details?.open).toBe(true);
    const message = screen.getByText('位置の公開精度を選んでください。');
    expect(details?.contains(message)).toBe(true);
    expect(screen.getByRole('group', { name: '投稿に位置情報を付ける' }).getAttribute('aria-invalid')).toBeNull();
  });
});

describe('LocationField（磨き込み）', () => {
  it('編集を開いたときの初めの確かめは読み上げの文を変えず、結果は国外の注記と地図に使う。そのあとの変更は読み上げる (13.4, 2.5)', async () => {
    previewMock.mockResolvedValue(SEOUL);
    renderWithI18n(<Harness initial={initialLocationValue('municipality', { ...PICKED, precision: 'municipality' })} />);
    const before = liveRegion().textContent;
    expect(before).toBe('');
    await settle();
    expect(previewMock).toHaveBeenCalledTimes(1);
    expect(liveRegion().textContent).toBe(before);
    expect(screen.getByText(/国外の地点では/)).toBeTruthy();
    expect(mapState.props?.domestic).toBe(false);
    fireEvent.click(screen.getByRole('radio', { name: '都道府県', hidden: true }));
    await settle();
    expect(liveRegion().textContent).toBe('地点を 大韓民国 に置きました');
  });

  it('同じ地点で精度だけを変えて確かめ直すあいだも、国外の注記とその結び付けを保つ (2.5)', async () => {
    previewMock.mockResolvedValue(SEOUL);
    renderWithI18n(<Harness initial={{ enabled: true, point: null, precision: 'municipality' }} />);
    pick();
    await settle();
    const note = screen.getByText(/国外の地点では/);
    fireEvent.click(screen.getByRole('radio', { name: '都道府県', hidden: true }));
    await settle(100);
    expect(liveRegion().textContent).toBe('地点を確かめています…');
    const stillNote = screen.getByText(/国外の地点では/);
    expect(stillNote.id).toBe(note.id);
    const group = screen.getByRole('group', { name: '位置の公開精度', hidden: true });
    expect(group.getAttribute('aria-describedby')?.split(' ')).toContain(note.id);
  });

  it('チェックボックスをオフにすると現在地の失敗の文を消し、オンに戻しても出さない (1.5)', () => {
    renderWithI18n(<Harness initial={{ enabled: true, point: PICKED, precision: 'municipality' }} />);
    fireEvent.click(screen.getByRole('button', { name: '現在地を使う' }));
    const failure = getCurrentPosition.mock.calls[0]?.[1];
    act(() => failure?.({ code: 1, message: 'denied' } as GeolocationPositionError));
    expect(screen.getByText('現在地を取得できませんでした。地点は変わっていません。')).toBeTruthy();
    fireEvent.click(checkbox());
    fireEvent.click(checkbox());
    expect(screen.queryByText('現在地を取得できませんでした。地点は変わっていません。')).toBeNull();
  });

  const OTHER = { latitude: 35.0, longitude: 139.0 };

  it('国外の結果のあとで別の地点を置くと、確かめ直すあいだは国外の注記を出さない (2.5)', async () => {
    previewMock.mockResolvedValue(SEOUL);
    renderWithI18n(<Harness initial={{ enabled: true, point: null, precision: 'municipality' }} />);
    pick();
    await settle();
    expect(screen.getByText(/国外の地点では/)).toBeTruthy();
    mapState.picked = OTHER;
    pick();
    await settle(100);
    expect(screen.queryByText(/国外の地点では/)).toBeNull();
    const group = screen.getByRole('group', { name: '位置の公開精度', hidden: true });
    expect(group.getAttribute('aria-describedby') ?? '').not.toContain('note');
    // 地図の縮尺の上限は行き来させない
    expect(mapState.props?.domestic).toBe(false);
  });

  it.each([
    ['503', { ok: false, kind: 'message', messageKey: 'error.unavailable' }],
    ['陸から遠い', { ok: false, kind: 'field', messageKey: 'location.error.far-from-land' }],
  ] as const)('別の地点の確かめが失敗（%s）しても、国外の注記を出さない (2.5)', async (_label, failure) => {
    previewMock.mockResolvedValueOnce(SEOUL).mockResolvedValueOnce(failure);
    renderWithI18n(<Harness initial={{ enabled: true, point: null, precision: 'municipality' }} />);
    pick();
    await settle();
    expect(screen.getByText(/国外の地点では/)).toBeTruthy();
    mapState.picked = OTHER;
    pick();
    await settle();
    expect(previewMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/国外の地点では/)).toBeNull();
  });

  it('開いたときに確かめられなかった（503 など）ことは、読み上げの領域に出す', async () => {
    previewMock.mockResolvedValue({ ok: false, kind: 'message', messageKey: 'error.unavailable' });
    renderWithI18n(<Harness initial={initialLocationValue('municipality', { ...PICKED, precision: 'municipality' })} />);
    await settle();
    expect(liveRegion().textContent).not.toBe('');
  });
});
