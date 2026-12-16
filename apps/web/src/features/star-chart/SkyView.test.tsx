// 全天図の部品の単体テスト（design.md「SkyView」）。jsdom に Canvas がないので、getContext を
// 描いた操作を記録する代わりの実装にする
import type { SkySnapshot } from '@menehune/astro-core/contract';
import { createTranslator, loadMessages } from '@menehune/i18n';
import { loadStarCatalog, type StarCatalog } from '@menehune/star-catalog';
import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithI18n } from '../../test/render';
import { captionOf, describeSky } from './describe';
import { buildScene } from './scene';
import { DAYTIME_OPACITY, SkyFigure, SkyView } from './SkyView';

// 星表の読み込みは本物を使い、読み込み中と失敗のテストだけ差し替える
vi.mock('@menehune/star-catalog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@menehune/star-catalog')>();
  return { ...actual, loadStarCatalog: vi.fn(actual.loadStarCatalog) };
});

/** 単位行列：地平座標 = 赤道座標（天の北極が天頂） */
const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1] as const;

const NIGHT: SkySnapshot = {
  at: '2026-11-16T11:00:00Z',
  bodies: [
    { id: 'sun', altitudeDeg: -20, azimuthDeg: 270 },
    { id: 'moon', altitudeDeg: 30, azimuthDeg: 90 },
    { id: 'mercury', altitudeDeg: -5, azimuthDeg: 250 },
    { id: 'venus', altitudeDeg: -3, azimuthDeg: 240 },
    { id: 'mars', altitudeDeg: 50, azimuthDeg: 180 },
    { id: 'jupiter', altitudeDeg: -1, azimuthDeg: 30 },
    { id: 'saturn', altitudeDeg: -20, azimuthDeg: 40 },
    { id: 'uranus', altitudeDeg: -30, azimuthDeg: 50 },
    { id: 'neptune', altitudeDeg: -40, azimuthDeg: 60 },
  ],
  eqjToHor: IDENTITY,
  daytime: false,
};

const DAY: SkySnapshot = {
  ...NIGHT,
  bodies: NIGHT.bodies.map((b) => (b.id === 'sun' ? { ...b, altitudeDeg: 40 } : b)),
  daytime: true,
};

const COLORS = {
  '--color-bg': 'rgb(1, 1, 1)',
  '--color-text': 'rgb(2, 2, 2)',
  '--color-text-muted': 'rgb(3, 3, 3)',
  '--color-border': 'rgb(4, 4, 4)',
};

/** 描いた操作を記録する Canvas の代わり */
interface FakeContext {
  readonly fills: string[];
  readonly strokes: string[];
  /** fill と stroke のときの globalAlpha（色とつなげて「色@不透明度」） */
  readonly painted: string[];
  clears: number;
  readonly transforms: number[][];
}

function fakeContext(record: FakeContext): CanvasRenderingContext2D {
  let fillStyle = '';
  let strokeStyle = '';
  const noop = () => {};
  const context = {
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(value: string) {
      fillStyle = value;
    },
    get strokeStyle() {
      return strokeStyle;
    },
    set strokeStyle(value: string) {
      strokeStyle = value;
    },
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    arc: noop,
    closePath: noop,
    fill() {
      record.fills.push(fillStyle);
      record.painted.push(`fill ${fillStyle}@${this.globalAlpha}`);
    },
    stroke() {
      record.strokes.push(strokeStyle);
      record.painted.push(`stroke ${strokeStyle}@${this.globalAlpha}`);
    },
    clearRect: () => {
      record.clears += 1;
    },
    setTransform: (...args: number[]) => record.transforms.push(args),
    measureText: (text: string) => ({ width: text.length * 10 }),
  };
  return context as unknown as CanvasRenderingContext2D;
}

let catalog: StarCatalog;
let record: FakeContext;

beforeAll(async () => {
  catalog = await loadStarCatalog();
});

beforeEach(() => {
  record = { fills: [], strokes: [], painted: [], clears: 0, transforms: [] };
  // 本物と同じく、同じ Canvas には同じ文脈を返す（描き直しで globalAlpha などが残ることも確かめるため）
  const contexts = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    const context = contexts.get(this) ?? fakeContext(record);
    contexts.set(this, context);
    return context;
  } as never);
  for (const [name, value] of Object.entries(COLORS)) document.documentElement.style.setProperty(name, value);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute('style');
  document.documentElement.removeAttribute('data-theme');
});

const DATE_TIME = '2026年11月16日 20:00';
const PLACE = '東京都 新宿区（東京都庁）（北緯 35.69°、東経 139.69°）';

function renderFigure(sky: SkySnapshot = NIGHT, locale: 'ja' | 'en' = 'ja') {
  return renderWithI18n(<SkyFigure catalog={catalog} sky={sky} limit={5} dateTime={DATE_TIME} placeLabel={PLACE} />, { locale });
}

const ja = createTranslator(loadMessages('ja'));

/** 代替テキストの文は名前の配置によらない（scene.visible から作る）ので、幅 0 の見積もりで組み立てる */
function expectedDescription(sky: SkySnapshot, limit: 4 | 5 | 6.5 = 5): string {
  const scene = buildScene({ catalog, sky, limit, radius: 190, t: ja, measure: () => 0 });
  return describeSky(scene, { dateTime: DATE_TIME, placeLabel: PLACE, t: ja });
}

const texts = (container: HTMLElement, selector: string): string[] => [...container.querySelectorAll(selector)].map((el) => el.textContent ?? '');

describe('SkyFigure：全天図の描画 (5.2, 5.6, 6.6, 7.2, 7.3, 8.1, 13.3)', () => {
  it('正方形の枠に Canvas と SVG を重ね、SVG に地平線と方位の文字を描く (5.2)', () => {
    const { container } = renderFigure();
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('viewBox')).toBe('-220 -220 440 440');
    expect(container.querySelector('canvas')).not.toBeNull();
    expect(container.querySelectorAll('circle[data-horizon]')).toHaveLength(1);
    expect(texts(container, 'text[data-direction]')).toEqual(['北', '東', '南', '西']);
  });

  it('地平線の上の天体だけに印と名前を描き、月は円、惑星はひし形、太陽は光線の円にする (7.1–7.3)', () => {
    const { container } = renderFigure();
    expect(texts(container, 'text[data-label="body"]').sort()).toEqual(['月', '火星'].sort());
    const moon = container.querySelector('g[data-body="moon"]');
    expect(moon?.getAttribute('data-kind')).toBe('moon');
    expect(moon?.querySelector('circle')).not.toBeNull();
    const mars = container.querySelector('g[data-body="mars"]');
    expect(mars?.getAttribute('data-kind')).toBe('planet');
    expect(mars?.querySelector('path')?.getAttribute('d')).toMatch(/Z$/);
    expect(container.querySelector('g[data-body="venus"]')).toBeNull();

    const day = renderFigure(DAY);
    const sun = day.container.querySelector('g[data-body="sun"]');
    expect(sun?.getAttribute('data-kind')).toBe('sun');
    expect(sun?.querySelector('circle')).not.toBeNull();
    expect(sun?.querySelector('path')?.getAttribute('d')?.match(/M/g)).toHaveLength(8);
  });

  it('星座名と恒星の名前を SVG の文字で描く（星座名は控えめの印を付ける）(6.6)', () => {
    const { container } = renderFigure();
    const constellations = texts(container, 'text[data-label="constellation"]');
    expect(constellations.length).toBeGreaterThan(0);
    expect(constellations.every((name) => name.endsWith('座'))).toBe(true);
    expect(texts(container, 'text[data-label="star"]').length).toBeGreaterThan(0);
  });

  it('言語に合わせた名前で描く', () => {
    const { container } = renderFigure(NIGHT, 'en');
    expect(texts(container, 'text[data-direction]')).toEqual(['N', 'E', 'S', 'W']);
    expect(texts(container, 'text[data-label="body"]').sort()).toEqual(['Mars', 'Moon']);
  });

  it('Canvas に空、星座線、恒星を、トークンの色で描く (5.6)', () => {
    renderFigure();
    expect(record.fills).toContain(COLORS['--color-bg']);
    expect(record.fills).toContain(COLORS['--color-text']);
    expect(record.fills).not.toContain(COLORS['--color-text-muted']);
    expect(record.strokes).toContain(COLORS['--color-border']);
  });

  it('夜は恒星、星座線、名前を不透明で描く', () => {
    const { container } = renderFigure();
    expect(container.querySelector('[data-daytime]')).toBeNull();
    expect(record.painted).toContain(`fill ${COLORS['--color-text']}@1`);
    expect(record.painted).toContain(`stroke ${COLORS['--color-border']}@1`);
    expect(container.querySelector('g[data-layer="star-labels"]')?.getAttribute('opacity')).toBeNull();
    expect(container.querySelector('g[data-layer="constellation-labels"]')?.getAttribute('opacity')).toBeNull();
  });

  it('昼間は恒星、星座線、恒星と星座の名前を、夜と同じ色で不透明度を下げて淡く描き、天体はそのまま描く (8.1, 8.2)', () => {
    expect(DAYTIME_OPACITY).toBeGreaterThan(0);
    expect(DAYTIME_OPACITY).toBeLessThan(1);
    const { container } = renderFigure(DAY);
    expect(container.querySelector('[data-daytime]')).not.toBeNull();
    // 空の円は不透明、恒星と星座線は夜の色で不透明度を下げる
    expect(record.painted).toContain(`fill ${COLORS['--color-bg']}@1`);
    expect(record.painted).toContain(`fill ${COLORS['--color-text']}@${DAYTIME_OPACITY}`);
    expect(record.painted).toContain(`stroke ${COLORS['--color-border']}@${DAYTIME_OPACITY}`);
    expect(record.painted).not.toContain(`fill ${COLORS['--color-text']}@1`);
    expect(record.fills).not.toContain(COLORS['--color-text-muted']);
    expect(record.strokes).not.toContain(COLORS['--color-text-muted']);
    // 恒星と星座の名前は SVG のまとまりごと淡くする。天体の印と名前、方位の文字は淡くしない
    expect(container.querySelector('g[data-layer="star-labels"]')?.getAttribute('opacity')).toBe(String(DAYTIME_OPACITY));
    expect(container.querySelector('g[data-layer="constellation-labels"]')?.getAttribute('opacity')).toBe(String(DAYTIME_OPACITY));
    expect(container.querySelector('g[data-body="sun"]')?.closest('[opacity]')).toBeNull();
    expect(container.querySelector('text[data-direction]')?.closest('[opacity]')).toBeNull();
  });

  it('昼から夜に描き直すと、空の円も恒星も不透明に戻る', () => {
    const view = renderFigure(DAY);
    record.painted.length = 0;
    view.rerender(<SkyFigure catalog={catalog} sky={NIGHT} limit={5} dateTime={DATE_TIME} placeLabel={PLACE} />);
    expect(record.painted).toContain(`fill ${COLORS['--color-bg']}@1`);
    expect(record.painted).toContain(`fill ${COLORS['--color-text']}@1`);
    expect(record.painted.some((entry) => entry.endsWith(`@${DAYTIME_OPACITY}`))).toBe(false);
  });

  it('Canvas は画素の密度に合わせた解像度にする (13.3)', () => {
    vi.stubGlobal('devicePixelRatio', 2);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300);
    const { container } = renderFigure();
    const canvas = container.querySelector('canvas') as HTMLCanvasElement;
    expect(canvas.width).toBe(600);
    expect(canvas.height).toBe(600);
    // 図の座標（-220〜220）を Canvas の画素に写す：拡大率は 600 / 440、原点は中心
    expect(record.transforms.at(-1)).toEqual([600 / 440, 0, 0, 600 / 440, 300, 300]);
  });

  it('テーマの属性を変えると、新しい色で描き直す (5.6)', async () => {
    renderFigure();
    const before = record.clears;
    document.documentElement.style.setProperty('--color-bg', 'rgb(9, 9, 9)');
    act(() => {
      document.documentElement.setAttribute('data-theme', 'dark');
    });
    await waitFor(() => expect(record.clears).toBeGreaterThan(before));
    expect(record.fills).toContain('rgb(9, 9, 9)');
  });

  it('OS の配色の変化と、枠の大きさの変化で描き直す (5.6, 13.3)', () => {
    const mediaListeners: (() => void)[] = [];
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        matches: false,
        addEventListener: (_type: string, listener: () => void) => mediaListeners.push(listener),
        removeEventListener: vi.fn(),
      })),
    );
    const resizeCallbacks: (() => void)[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resizeCallbacks.push(callback);
        }
        observe() {}
        disconnect() {}
      },
    );
    renderFigure();
    expect(mediaListeners.length).toBeGreaterThan(0);
    expect(resizeCallbacks.length).toBeGreaterThan(0);

    const beforeMedia = record.clears;
    act(() => mediaListeners.forEach((listener) => listener()));
    expect(record.clears).toBeGreaterThan(beforeMedia);

    const beforeResize = record.clears;
    act(() => resizeCallbacks.forEach((callback) => callback()));
    expect(record.clears).toBeGreaterThan(beforeResize);
  });
});

describe('SkyFigure：読み上げと説明 (5.5, 8.3, 10.1, 10.5)', () => {
  it('枠を 1 枚の画像として読み上げ、代替テキストは describeSky の文。Canvas と SVG は読み上げない (10.1)', () => {
    const { container } = renderFigure();
    const image = screen.getByRole('img');
    expect(image.getAttribute('aria-label')).toBe(expectedDescription(NIGHT));
    expect(image.getAttribute('aria-label')).toContain('月');
    expect(container.querySelector('canvas')?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('図の下にキャプションを出す (5.5)', () => {
    const { container } = renderFigure();
    const caption = container.querySelector('figure > figcaption');
    expect(caption?.textContent).toBe(captionOf({ dateTime: DATE_TIME, placeLabel: PLACE, t: ja }));
  });

  it('条件を変えて描き直すと、代替テキストを更新する (10.5)', () => {
    const view = renderFigure();
    view.rerender(<SkyFigure catalog={catalog} sky={DAY} limit={6.5} dateTime={DATE_TIME} placeLabel={PLACE} />);
    const label = screen.getByRole('img').getAttribute('aria-label');
    expect(label).toBe(expectedDescription(DAY, 6.5));
    expect(label).not.toBe(expectedDescription(NIGHT));
  });

  it('昼間だけ、図の下に注記を出す (8.3)', () => {
    const night = renderFigure();
    expect(screen.queryByText('昼間は明るい星も肉眼では見えません（参考表示）。')).toBeNull();
    night.unmount();
    renderFigure(DAY);
    expect(screen.getByText('昼間は明るい星も肉眼では見えません（参考表示）。')).toBeTruthy();
  });
});

describe('SkyView：星表の読み込み (13.4, 14.1)', () => {
  const props = { sky: NIGHT, limit: 5 as const, dateTime: DATE_TIME, placeLabel: PLACE };

  it('星表の読み込み中は読み込み中を出し、読み込めたら全天図を出す (13.4)', async () => {
    let resolve: (value: StarCatalog) => void = () => {};
    vi.mocked(loadStarCatalog).mockImplementationOnce(() => new Promise<StarCatalog>((r) => (resolve = r)));
    renderWithI18n(<SkyView {...props} />);
    expect(screen.getByRole('status').textContent).toBe('星図を読み込んでいます…');
    expect(screen.queryByRole('img')).toBeNull();
    await act(async () => resolve(catalog));
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe(expectedDescription(NIGHT));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('星表を読み込めなければ、読み上げられる警告を出す (14.1)', async () => {
    vi.mocked(loadStarCatalog).mockImplementationOnce(() => Promise.reject(new Error('chunk failed')));
    renderWithI18n(<SkyView {...props} />);
    expect((await screen.findByRole('alert')).textContent).toBe('データを取得できませんでした。時間をおいてもう一度お試しください。');
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('条件が替わっても星表を読み込み直さない', async () => {
    vi.mocked(loadStarCatalog).mockClear();
    const view = renderWithI18n(<SkyView {...props} />);
    await screen.findByRole('img');
    view.rerender(<SkyView {...props} sky={DAY} limit={4} />);
    await screen.findByText('昼間は明るい星も肉眼では見えません（参考表示）。');
    expect(loadStarCatalog).toHaveBeenCalledTimes(1);
  });
});
