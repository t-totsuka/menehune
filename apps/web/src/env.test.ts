import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadWebEnv } from './env';

describe('loadWebEnv', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('API の内部の URL と、既定の地図の設定（地理院タイルの標準地図）を返す (11.4)', () => {
    expect(loadWebEnv({ API_INTERNAL_URL: 'http://api:8787' })).toEqual({
      API_INTERNAL_URL: 'http://api:8787',
      MAP_TILE_URL: 'https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png',
      MAP_TILE_ATTRIBUTION: '地理院タイル',
      MAP_TILE_ATTRIBUTION_URL: 'https://maps.gsi.go.jp/development/ichiran.html',
      MAP_MAX_ZOOM: 18,
      MAP_MAX_ZOOM_ABROAD: 8,
    });
  });

  it('地図の画像の提供元を設定で替えられる (11.4)', () => {
    expect(
      loadWebEnv({
        API_INTERNAL_URL: 'http://api:8787',
        MAP_TILE_URL: 'https://tile.example.jp/{z}/{x}/{y}.png',
        MAP_TILE_ATTRIBUTION: 'Example Tiles',
        MAP_TILE_ATTRIBUTION_URL: 'https://tile.example.jp/terms',
        MAP_MAX_ZOOM: '17',
        MAP_MAX_ZOOM_ABROAD: '6',
      }),
    ).toMatchObject({
      MAP_TILE_URL: 'https://tile.example.jp/{z}/{x}/{y}.png',
      MAP_TILE_ATTRIBUTION: 'Example Tiles',
      MAP_TILE_ATTRIBUTION_URL: 'https://tile.example.jp/terms',
      MAP_MAX_ZOOM: 17,
      MAP_MAX_ZOOM_ABROAD: 6,
    });
    // 空の値は書いていないものとして、既定を使う（.env の `FOO=`）
    expect(loadWebEnv({ API_INTERNAL_URL: 'http://api:8787', MAP_MAX_ZOOM_ABROAD: '' }).MAP_MAX_ZOOM_ABROAD).toBe(8);
  });

  it('末尾の / を取り除く（rewrites の転送先を組み立てるため）', () => {
    expect(loadWebEnv({ API_INTERNAL_URL: 'http://api:8787/' }).API_INTERNAL_URL).toBe('http://api:8787');
  });

  it.each([
    ['足りない', {}, 'missing environment variable: API_INTERNAL_URL'],
    ['http でない', { API_INTERNAL_URL: 'ftp://api:8787' }, 'invalid environment variable: API_INTERNAL_URL'],
    ['地図の画像の URL が http でない', { API_INTERNAL_URL: 'http://api:8787', MAP_TILE_URL: 'ftp://tile/{z}/{x}/{y}.png' }, 'invalid environment variable: MAP_TILE_URL'],
    ['地図の画像の URL に {z}・{x}・{y} がない', { API_INTERNAL_URL: 'http://api:8787', MAP_TILE_URL: 'https://tile.example.jp/tile.png' }, 'invalid environment variable: MAP_TILE_URL'],
    ['出典のリンクが http でない', { API_INTERNAL_URL: 'http://api:8787', MAP_TILE_ATTRIBUTION_URL: 'ftp://tile.example.jp' }, 'invalid environment variable: MAP_TILE_ATTRIBUTION_URL'],
    ['最大の縮尺が整数でない', { API_INTERNAL_URL: 'http://api:8787', MAP_MAX_ZOOM: '18.5' }, 'invalid environment variable: MAP_MAX_ZOOM'],
    ['国外の最大の縮尺が範囲の外', { API_INTERNAL_URL: 'http://api:8787', MAP_MAX_ZOOM_ABROAD: '-1' }, 'invalid environment variable: MAP_MAX_ZOOM_ABROAD'],
    ['国外の最大の縮尺が国内より大きい', { API_INTERNAL_URL: 'http://api:8787', MAP_MAX_ZOOM: '10', MAP_MAX_ZOOM_ABROAD: '12' }, 'invalid environment variable: MAP_MAX_ZOOM_ABROAD'],
  ])('%s ときは変数の名前を出して止まる (1.5)', (_label, source, message) => {
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`exit ${code}`);
    }) as typeof process.exit);

    expect(() => loadWebEnv(source)).toThrow('exit 1');
    expect(String(stderr.mock.calls[0]?.[0])).toContain(`[web] ${message}`);
    expect(String(stderr.mock.calls[0]?.[0])).not.toContain('ftp://');
  });
});
