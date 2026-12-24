// 投稿の詳細の画面の、「場所と空のようす」のつなぎ（080 の design.md「詳細の表示」、5.1、5.2、5.8）のテスト。
// 詳細の読み取りとログイン状態、地図の設定を差し替え、「場所と空のようす」（async の Server の部品）は受けた props を
// 記録する代わりの部品にする（中身は PlaceAndSky.test.tsx で確かめる）
import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Loaded, PostDetail } from '../../../features/posts-comments/load';
import type { Viewer } from '../../../platform/viewer';
import { renderWithI18n } from '../../../test/render';

const state = vi.hoisted(() => ({
  detail: null as Loaded<PostDetail> | null,
  viewer: { kind: 'guest' } as Viewer,
}));
vi.mock('../../../features/posts-comments/load', () => ({ loadPostDetail: vi.fn(async () => state.detail) }));
vi.mock('../../../platform/viewer', () => ({ getViewer: vi.fn(async () => state.viewer) }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
const MAP_CONFIG = vi.hoisted(() => ({
  tileUrl: 'https://tiles.example/{z}/{x}/{y}.png',
  attribution: '地理院タイル',
  attributionUrl: 'https://maps.gsi.go.jp/development/ichiran.html',
  maxZoom: 18,
  maxZoomAbroad: 8,
}));
vi.mock('../../../features/post-location-weather/map-config', () => ({ loadMapConfig: () => MAP_CONFIG }));
const placeAndSky = vi.hoisted(() => ({ props: [] as unknown[] }));
vi.mock('../../../features/post-location-weather/PlaceAndSky', () => ({
  PlaceAndSky: (props: unknown) => {
    placeAndSky.props.push(props);
    return (
      <section aria-labelledby="place-and-sky-heading">
        <h2 id="place-and-sky-heading">場所と空のようす</h2>
      </section>
    );
  },
}));

const { default: PostDetailPage } = await import('./page');

const ID = '0b7e6d3c-1f2a-4b5c-8d9e-0a1b2c3d4e5f';
type VisibleDetail = Extract<PostDetail, { status: 'visible' }>;
const LOCATION: NonNullable<VisibleDetail['location']> = {
  public: {
    effective: 'municipality',
    areaCode: '20305',
    point: { latitude: 35.9, longitude: 138.5 },
    place: { country: { code: 'JP', ja: '日本', en: 'Japan' }, prefecture: { code: '20', ja: '長野県' }, municipality: '南牧村' },
    domestic: true,
    timeZone: 'Asia/Tokyo',
  },
  weather: { status: 'pending' },
};
const visible: VisibleDetail = {
  status: 'visible',
  post: {
    id: ID,
    authorName: '星見の会員',
    targetDate: '2026-11-16',
    body: '今夜はしし座流星群を見に行きます',
    guestVisible: true,
    createdAt: '2026-11-10T03:00:00.000Z',
    editedAt: null,
  },
  isAuthor: false,
  hiddenForOthers: false,
  comments: [],
  canComment: false,
  commentLimitReached: false,
  location: null,
};

beforeEach(() => {
  state.detail = null;
  state.viewer = { kind: 'guest' };
  placeAndSky.props = [];
});

async function renderPage() {
  return renderWithI18n(<>{await PostDetailPage({ params: Promise.resolve({ id: ID }) })}</>);
}

const section = () => screen.queryByRole('region', { name: '場所と空のようす' });

describe('投稿の詳細の画面の「場所と空のようす」(080 の 5.1、5.2、5.8)', () => {
  it('位置のある見られる投稿は、投稿とコメントの下に節を置き、位置、対象日、地図の設定を渡す (5.1)', async () => {
    state.detail = { ok: true, data: { ...visible, location: LOCATION } };
    await renderPage();
    const placed = section();
    expect(placed).not.toBeNull();
    const comments = screen.getByRole('region', { name: 'コメント' });
    expect((comments.compareDocumentPosition(placed!) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0).toBe(true);
    expect(placeAndSky.props).toEqual([{ location: LOCATION, targetDate: '2026-11-16', mapConfig: MAP_CONFIG }]);
  });

  it('位置のない投稿には、節を置かない (5.2)', async () => {
    state.detail = { ok: true, data: visible };
    await renderPage();
    expect(screen.getByRole('article', { name: '投稿の内容' })).toBeTruthy();
    expect(section()).toBeNull();
    expect(placeAndSky.props).toEqual([]);
  });

  it.each(['members-only', 'hidden', 'deleted'] as const)('%s の投稿には、節を置かない (5.8)', async (status) => {
    state.detail = { ok: true, data: { status } };
    await renderPage();
    expect(section()).toBeNull();
    expect(placeAndSky.props).toEqual([]);
  });
});
