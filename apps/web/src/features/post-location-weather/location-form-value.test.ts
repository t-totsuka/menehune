// フォームの位置の欄の値（design.md「LocationField / PrecisionField」の LocationFieldValue と toLocationInput）の単体テスト
// (1.2, 1.9, 1.10, 1.11, 2.2)
import { describe, expect, it } from 'vitest';
import { initialLocationValue, toLocationInput } from './location-form-value';

const POINT = { latitude: 35.9123, longitude: 138.4567 };

describe('initialLocationValue', () => {
  it('作成ではオフで、地点はなく、精度は会員の既定にする (1.2, 2.2)', () => {
    expect(initialLocationValue('prefecture')).toEqual({ enabled: false, point: null, precision: 'prefecture' });
    expect(initialLocationValue('exact', null)).toEqual({ enabled: false, point: null, precision: 'exact' });
  });

  it('編集で位置があれば、オンにして保存した地点と精度にする (1.11)', () => {
    expect(initialLocationValue('municipality', { ...POINT, precision: 'fuzzed-1km' })).toEqual({
      enabled: true,
      point: POINT,
      precision: 'fuzzed-1km',
    });
  });
});

describe('toLocationInput', () => {
  it('オフなら位置なし（null）を送る (1.10)', () => {
    expect(toLocationInput({ enabled: false, point: POINT, precision: 'exact' })).toEqual({ ok: true, input: null });
    expect(toLocationInput({ enabled: false, point: null, precision: 'exact' })).toEqual({ ok: true, input: null });
  });

  it('オンで地点がなければ、地点を指定する誤りにする (1.9)', () => {
    expect(toLocationInput({ enabled: true, point: null, precision: 'municipality' })).toEqual({
      ok: false,
      error: 'location.error.point-required',
    });
  });

  it('オンで地点の緯度経度が範囲の外なら、範囲の外の誤りにする (1.13)', () => {
    expect(toLocationInput({ enabled: true, point: { latitude: 91, longitude: 0 }, precision: 'exact' })).toEqual({
      ok: false,
      error: 'location.error.out-of-range',
    });
  });

  it('オンで地点があれば、地点と精度を送る', () => {
    expect(toLocationInput({ enabled: true, point: POINT, precision: 'country' })).toEqual({
      ok: true,
      input: { latitude: POINT.latitude, longitude: POINT.longitude, precision: 'country' },
    });
  });
});
