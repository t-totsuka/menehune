import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderWithI18n } from '../../test/render';
import type { ChartConditions } from './conditions';
import { ConditionsForm } from './ConditionsForm';

const tokyo: ChartConditions = {
  at: '2026-11-16T20:00',
  latitude: 35.6895,
  longitude: 139.6917,
  place: { kind: 'preset', code: '13' },
  limit: 5,
};

function renderForm(conditions: ChartConditions = tokyo) {
  const onCommit = vi.fn<(next: ChartConditions) => void>();
  const onLimitChange = vi.fn<(limit: 4 | 5 | 6.5) => void>();
  const view = renderWithI18n(<ConditionsForm conditions={conditions} onCommit={onCommit} onLimitChange={onLimitChange} />);
  return { onCommit, onLimitChange, view };
}

const dateTimeInput = (): HTMLInputElement => screen.getByLabelText('日時');
const latInput = (): HTMLInputElement => screen.getByLabelText('緯度');
const lonInput = (): HTMLInputElement => screen.getByLabelText('経度');
const presetSelect = (): HTMLSelectElement => screen.getByLabelText('都道府県庁所在地');
const limitSelect = (): HTMLSelectElement => screen.getByLabelText('限界等級');
const submit = (): HTMLElement => screen.getByRole('button', { name: 'この条件で描く' });
const locate = (): HTMLElement => screen.getByRole('button', { name: '現在地' });

/** aria-describedby の id の要素の文 */
function describedText(element: HTMLElement): string {
  const ids = (element.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
  return ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
}

type Geolocate = (success: PositionCallback, error?: PositionErrorCallback | null, options?: PositionOptions) => void;

function stubGeolocation(impl: Geolocate | undefined) {
  const geolocation = impl === undefined ? undefined : { getCurrentPosition: vi.fn(impl) };
  Object.defineProperty(navigator, 'geolocation', { value: geolocation, configurable: true });
  return geolocation;
}

afterEach(() => {
  Reflect.deleteProperty(navigator, 'geolocation');
});

describe('ConditionsForm (2.1, 2.4, 3.1–3.4, 3.7, 3.8, 6.2)', () => {
  it('条件を入力欄に入れ、日時は分の刻みの日本時間で、ヒントを結び付ける (2.1)', () => {
    renderForm();
    expect(dateTimeInput().type).toBe('datetime-local');
    expect(dateTimeInput().getAttribute('step')).toBe('60');
    expect(dateTimeInput().value).toBe('2026-11-16T20:00');
    expect(describedText(dateTimeInput())).toContain('日本時間（JST）で指定します。');
    expect(latInput().value).toBe('35.6895');
    expect(lonInput().value).toBe('139.6917');
    expect(latInput().getAttribute('inputmode')).toBe('decimal');
    expect(describedText(latInput())).toContain('北緯と東経は正');
    expect(presetSelect().value).toBe('13');
    expect(presetSelect().options).toHaveLength(48);
    expect(presetSelect().options[0]?.textContent).toBe('指定なし');
    expect(limitSelect().value).toBe('5');
    expect([...limitSelect().options].map((o) => o.textContent)).toEqual(['4 等', '5 等', '6.5 等（星表のすべて）']);
  });

  it('確定のボタンで、入力した条件を確定する。手で緯度経度を変えると地点は緯度経度だけになる (2.1, 3.1)', () => {
    const { onCommit } = renderForm();
    fireEvent.change(dateTimeInput(), { target: { value: '2026-11-17T21:30' } });
    fireEvent.change(latInput(), { target: { value: '−33.8688' } });
    fireEvent.change(lonInput(), { target: { value: '151.2093' } });
    expect(presetSelect().value).toBe('');
    fireEvent.click(submit());
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith({ at: '2026-11-17T21:30', latitude: -33.8688, longitude: 151.2093, place: { kind: 'coordinates' }, limit: 5 });
  });

  it('日時だけを変えても、地点（プリセット）はそのまま確定する', () => {
    const { onCommit } = renderForm();
    fireEvent.change(dateTimeInput(), { target: { value: '2026-11-17T21:30' } });
    fireEvent.click(submit());
    expect(onCommit).toHaveBeenCalledWith({ ...tokyo, at: '2026-11-17T21:30' });
  });

  it('誤りの欄に aria-invalid と文言を結び付け、確定しない。直して確定すると誤りが消える (2.4, 3.7)', () => {
    const { onCommit } = renderForm();
    fireEvent.change(dateTimeInput(), { target: { value: '' } });
    fireEvent.change(latInput(), { target: { value: '100' } });
    fireEvent.change(lonInput(), { target: { value: 'abc' } });
    fireEvent.click(submit());
    expect(onCommit).not.toHaveBeenCalled();
    expect(dateTimeInput().getAttribute('aria-invalid')).toBe('true');
    expect(describedText(dateTimeInput())).toContain('日時を、日本時間の正しい年月日と時分で入力してください。');
    expect(latInput().getAttribute('aria-invalid')).toBe('true');
    expect(describedText(latInput())).toContain('緯度は −90〜90 の数で入力してください。');
    expect(lonInput().getAttribute('aria-invalid')).toBe('true');
    expect(describedText(lonInput())).toContain('経度は −180〜180 の数で入力してください。');

    fireEvent.change(dateTimeInput(), { target: { value: '2026-11-16T20:00' } });
    fireEvent.change(latInput(), { target: { value: '35' } });
    fireEvent.change(lonInput(), { target: { value: '139' } });
    fireEvent.click(submit());
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(dateTimeInput().getAttribute('aria-invalid')).toBeNull();
    expect(latInput().getAttribute('aria-invalid')).toBeNull();
    expect(screen.queryByText('緯度は −90〜90 の数で入力してください。')).toBeNull();
  });

  it('誤りのない欄には aria-invalid を付けない', () => {
    renderForm();
    fireEvent.change(latInput(), { target: { value: '91' } });
    fireEvent.click(submit());
    expect(latInput().getAttribute('aria-invalid')).toBe('true');
    expect(dateTimeInput().getAttribute('aria-invalid')).toBeNull();
    expect(lonInput().getAttribute('aria-invalid')).toBeNull();
  });

  it('プリセットを選ぶと緯度経度が入り、すぐに確定する (3.2)', () => {
    const { onCommit } = renderForm();
    fireEvent.change(presetSelect(), { target: { value: '01' } });
    expect(latInput().value).toBe('43.0642');
    expect(lonInput().value).toBe('141.3469');
    expect(onCommit).toHaveBeenCalledWith({ ...tokyo, latitude: 43.0642, longitude: 141.3469, place: { kind: 'preset', code: '01' } });
  });

  it('プリセットを選んでも、日時の欄が誤りなら確定しない', () => {
    const { onCommit } = renderForm();
    fireEvent.change(dateTimeInput(), { target: { value: '' } });
    fireEvent.change(presetSelect(), { target: { value: '01' } });
    expect(onCommit).not.toHaveBeenCalled();
    expect(dateTimeInput().getAttribute('aria-invalid')).toBe('true');
  });

  it('限界等級を選ぶとすぐに限界等級だけを渡し、まだ確定していない日時と地点の入力は残す (6.2)', () => {
    const { onCommit, onLimitChange, view } = renderForm();
    fireEvent.change(dateTimeInput(), { target: { value: '2026-11-17T21:30' } });
    fireEvent.change(latInput(), { target: { value: '40' } });
    fireEvent.change(limitSelect(), { target: { value: '6.5' } });
    expect(onLimitChange).toHaveBeenCalledWith(6.5);
    expect(onCommit).not.toHaveBeenCalled();
    // 呼ぶ側が限界等級だけを替えた条件を渡し直しても、入力欄は作り直さない
    act(() => {
      view.rerender(<ConditionsForm conditions={{ ...tokyo, limit: 6.5 }} onCommit={onCommit} onLimitChange={onLimitChange} />);
    });
    expect(limitSelect().value).toBe('6.5');
    expect(dateTimeInput().value).toBe('2026-11-17T21:30');
    expect(latInput().value).toBe('40');
  });

  it('現在地の成功で、小数 2 位に丸めた値を入れて地点を緯度経度にして確定する。高精度を求めず 10 秒で打ち切る (3.3, 3.4)', () => {
    const geolocation = stubGeolocation((success) => {
      success({ coords: { latitude: 35.681236, longitude: 139.767125 } } as GeolocationPosition);
    });
    const { onCommit } = renderForm();
    fireEvent.click(locate());
    expect(geolocation?.getCurrentPosition).toHaveBeenCalledTimes(1);
    const options = geolocation?.getCurrentPosition.mock.calls[0]?.[2];
    expect(options).toMatchObject({ enableHighAccuracy: false, timeout: 10_000 });
    expect(latInput().value).toBe('35.68');
    expect(lonInput().value).toBe('139.77');
    expect(presetSelect().value).toBe('');
    expect(onCommit).toHaveBeenCalledWith({ ...tokyo, latitude: 35.68, longitude: 139.77, place: { kind: 'coordinates' } });
  });

  it('現在地の拒否で、得られなかったことを出し、地点を変えない (3.8)', () => {
    stubGeolocation((_success, error) => {
      error?.({ code: 1, message: 'denied', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError);
    });
    const { onCommit } = renderForm();
    fireEvent.click(locate());
    expect(screen.getByRole('alert').textContent).toBe('現在地を得られませんでした。地点は変えていません。');
    expect(onCommit).not.toHaveBeenCalled();
    expect(latInput().value).toBe('35.6895');
    expect(lonInput().value).toBe('139.6917');
    expect(presetSelect().value).toBe('13');
  });

  it('Geolocation が使えないときも、得られなかったことを出す (3.8)', () => {
    stubGeolocation(undefined);
    const { onCommit } = renderForm();
    fireEvent.click(locate());
    expect(screen.getByRole('alert').textContent).toBe('現在地を得られませんでした。地点は変えていません。');
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('得られなかった案内は、次に確定すると消える', () => {
    stubGeolocation((_success, error) => {
      error?.({ code: 3, message: 'timeout', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError);
    });
    renderForm();
    fireEvent.click(locate());
    expect(screen.queryByRole('alert')).not.toBeNull();
    fireEvent.click(submit());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('確定した条件が替わると、入力欄をその条件にする', () => {
    const { onCommit, onLimitChange, view } = renderForm();
    fireEvent.change(dateTimeInput(), { target: { value: '2026-12-01T10:00' } });
    const next: ChartConditions = { ...tokyo, at: '2027-01-01T00:00', latitude: 43.0642, longitude: 141.3469, place: { kind: 'preset', code: '01' } };
    act(() => {
      view.rerender(<ConditionsForm conditions={next} onCommit={onCommit} onLimitChange={onLimitChange} />);
    });
    expect(dateTimeInput().value).toBe('2027-01-01T00:00');
    expect(latInput().value).toBe('43.0642');
    expect(presetSelect().value).toBe('01');
  });
});
