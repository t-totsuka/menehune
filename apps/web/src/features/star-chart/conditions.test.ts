// 星図の条件（design.md「Conditions」）の単体テスト (1.1, 2.1, 2.3, 2.4, 3.1, 3.3, 3.7, 4.1, 4.2, 4.4, 4.5)
import { describe, expect, it } from 'vitest';
import {
  defaultConditions,
  parseConditions,
  roundCoordinate,
  toSearchParams,
  validateForm,
  type ChartConditions,
  type ConditionsFormInput,
} from './conditions';

/** 日本時間の 2026-11-16 20:00:30（UTC 11:00:30） */
const NOW = new Date('2026-11-16T11:00:30Z');
const TOKYO: ChartConditions = { at: '2026-11-16T20:00', latitude: 35.6895, longitude: 139.6917, place: { kind: 'preset', code: '13' }, limit: 5 };

const parse = (query: string) => parseConditions(new URLSearchParams(query), NOW);

describe('defaultConditions', () => {
  it('uses the current minute in Japan time, the Tokyo Metropolitan Government preset and magnitude 5 (1.1, 6.2)', () => {
    expect(defaultConditions(NOW)).toEqual(TOKYO);
  });

  it('reads the date in Japan time even when UTC is still the previous day (2.3)', () => {
    expect(defaultConditions(new Date('2026-12-31T15:59:59Z')).at).toBe('2027-01-01T00:59');
  });
});

describe('parseConditions', () => {
  it('uses the defaults without reporting anything when the URL has no conditions (1.1)', () => {
    expect(parse('')).toEqual({ conditions: TOKYO, invalid: [] });
  });

  it('reads the date, place and limit from the URL (4.1, 4.2)', () => {
    expect(parse('at=2027-01-10T05:30&lat=-33.8688&lon=151.2093&mag=6.5')).toEqual({
      conditions: { at: '2027-01-10T05:30', latitude: -33.8688, longitude: 151.2093, place: { kind: 'coordinates' }, limit: 6.5 },
      invalid: [],
    });
  });

  it('round-trips any conditions through toSearchParams (4.3)', () => {
    const cases: ChartConditions[] = [
      TOKYO,
      { at: '0001-01-01T00:00', latitude: -90, longitude: -180, place: { kind: 'coordinates' }, limit: 4 },
      { at: '9999-12-31T23:59', latitude: 43.06, longitude: 141.35, place: { kind: 'named' as const, name: '札幌の丘 & "星"' }, limit: 6.5 },
      { at: '2026-02-28T12:00', latitude: 43.0642, longitude: 141.3469, place: { kind: 'preset', code: '01' }, limit: 5 },
    ];
    for (const conditions of cases) {
      expect(parseConditions(toSearchParams(conditions), NOW)).toEqual({ conditions, invalid: [] });
    }
  });

  it('writes the coordinates with at most 4 decimal places and the preset or the name', () => {
    expect(toSearchParams({ ...TOKYO, latitude: 35.689512, longitude: -0.00001, place: { kind: 'named', name: 'Somewhere' } }).toString()).toBe(
      'at=2026-11-16T20%3A00&lat=35.6895&lon=0&mag=5&name=Somewhere',
    );
    expect(toSearchParams(TOKYO).toString()).toBe('at=2026-11-16T20%3A00&lat=35.6895&lon=139.6917&mag=5&preset=13');
  });

  it.each([
    ['lat=91&lon=139.7', ['lat']],
    ['lat=35&lon=-180.1', ['lon']],
    ['lat=north&lon=east', ['lat', 'lon']],
    ['lat=35.5', ['lon']],
    ['lon=139.7', ['lat']],
    ['at=2026-13-01T00:00', ['at']],
    ['at=2026-02-29T00:00', ['at']],
    ['at=2026-11-16T24:00', ['at']],
    ['at=2026-11-16', ['at']],
    ['at=0000-01-01T00:00', ['at']],
    ['mag=3', ['mag']],
    ['mag=6', ['mag']],
    ['preset=48', ['place']],
    ['preset=1', ['place']],
  ])('replaces the wrong values of %s with the defaults and lists them (4.4)', (query, invalid) => {
    const { conditions, invalid: reported } = parse(query);
    expect(reported).toEqual(invalid);
    expect(conditions).toEqual(TOKYO);
  });

  it('keeps the valid values when another value is wrong (4.4)', () => {
    expect(parse('at=2026-13-01T00:00&lat=-33.8688&lon=151.2093&mag=3')).toEqual({
      conditions: { ...TOKYO, latitude: -33.8688, longitude: 151.2093, place: { kind: 'coordinates' } },
      invalid: ['at', 'mag'],
    });
  });

  it('uses the preset coordinates and ignores lat and lon when the URL has a preset (3.2)', () => {
    expect(parse('preset=01&lat=10&lon=20&name=ignored').conditions).toMatchObject({ latitude: 43.0642, longitude: 141.3469, place: { kind: 'preset', code: '01' } });
    // 正しくない緯度経度も、プリセットがあれば読まない
    expect(parse('preset=01&lat=100&lon=x').invalid).toEqual([]);
  });

  it('adds the place name to the coordinates when it has 1 to 40 characters (4.5)', () => {
    const forty = 'あ'.repeat(40);
    expect(parse(`lat=43.06&lon=141.35&name=${encodeURIComponent(forty)}`).conditions.place).toEqual({ kind: 'named', name: forty });
    // 絵文字のようなサロゲートペアも 1 文字に数える
    expect(parse(`lat=43.06&lon=141.35&name=${encodeURIComponent('🔭'.repeat(40))}`).conditions.place).toEqual({ kind: 'named', name: '🔭'.repeat(40) });
  });

  it('drops a name with 41 characters, or an empty name, and lists the place (4.4, 4.5)', () => {
    for (const name of ['あ'.repeat(41), '']) {
      expect(parse(`lat=43.06&lon=141.35&name=${encodeURIComponent(name)}`)).toEqual({
        conditions: { ...TOKYO, latitude: 43.06, longitude: 141.35, place: { kind: 'coordinates' } },
        invalid: ['place'],
      });
    }
  });

  it('ignores a name without coordinates, as the name only labels coordinates (4.5)', () => {
    expect(parse('name=Somewhere')).toEqual({ conditions: TOKYO, invalid: ['place'] });
  });
});

describe('validateForm', () => {
  const input: ConditionsFormInput = { at: '2027-01-10T05:30', latitude: ' -33.8688 ', longitude: '151.2093', place: { kind: 'coordinates' }, limit: 4 };

  it('returns the conditions read from the form fields (2.1, 3.1)', () => {
    expect(validateForm(input)).toEqual({
      ok: true,
      conditions: { at: '2027-01-10T05:30', latitude: -33.8688, longitude: 151.2093, place: { kind: 'coordinates' }, limit: 4 },
    });
  });

  it('accepts the seconds a browser may add and the minus sign −', () => {
    expect(validateForm({ ...input, at: '2027-01-10T05:30:00', latitude: '−33.8688' })).toMatchObject({ ok: true, conditions: { at: '2027-01-10T05:30', latitude: -33.8688 } });
  });

  it('returns a message key for each wrong field (2.4, 3.7)', () => {
    expect(validateForm({ ...input, at: '2026-02-30T00:00', latitude: '90.01', longitude: 'abc' })).toEqual({
      ok: false,
      errors: {
        at: 'screen.star-chart.invalid-datetime',
        lat: 'screen.star-chart.invalid-latitude',
        lon: 'screen.star-chart.invalid-longitude',
      },
    });
    expect(validateForm({ ...input, at: '', latitude: '', longitude: '1e2' })).toEqual({
      ok: false,
      errors: {
        at: 'screen.star-chart.invalid-datetime',
        lat: 'screen.star-chart.invalid-latitude',
        lon: 'screen.star-chart.invalid-longitude',
      },
    });
  });

  it('accepts the ends of the ranges (3.1)', () => {
    expect(validateForm({ ...input, latitude: '-90', longitude: '180' }).ok).toBe(true);
    expect(validateForm({ ...input, latitude: '+90', longitude: '-180.0' }).ok).toBe(true);
  });
});

describe('roundCoordinate', () => {
  it('rounds to 2 decimal places and never returns -0 (3.3)', () => {
    expect(roundCoordinate(35.68951)).toBe(35.69);
    expect(roundCoordinate(139.69171)).toBe(139.69);
    expect(roundCoordinate(-33.8688)).toBe(-33.87);
    expect(roundCoordinate(1.005)).toBe(1.01);
    expect(Object.is(roundCoordinate(-0.001), -0)).toBe(false);
  });
});
