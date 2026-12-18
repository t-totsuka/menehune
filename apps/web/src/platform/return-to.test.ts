import { describe, expect, it } from 'vitest';
import { loginHref, safeReturnPath } from './return-to';

describe('safeReturnPath', () => {
  it.each(['/', '/settings', '/settings?x=1', '/posts/1#comment-2', '/login-help', '/a/login'])('同じ origin の相対パス %j を通す (1.5、5.6)', (raw) => {
    expect(safeReturnPath(raw)).toBe(raw);
  });

  it.each([
    ['//evil.example', 'プロトコル相対 URL'],
    ['/\\evil.example', '「/\\」で始まる'],
    ['https://evil.example/', '絶対 URL'],
    ['javascript:alert(1)', 'スキーム付き'],
    ['settings', '「/」で始まらない'],
    ['', '空'],
    ['/\t/evil.example', 'タブ'],
    ['/settings\nLocation: x', '改行'],
    ['/a\u0000b', 'NUL'],
    ['/a\u007fb', 'DEL'],
    ['/login', 'ログインの画面'],
    ['/login/', 'ログインの画面の下'],
    ['/login/complete', 'ログインの完了'],
    ['/login?next=/settings', 'ログインの画面（クエリ付き）'],
    ['/login#x', 'ログインの画面（フラグメント付き）'],
    ['/./login', '正規化するとログインの画面'],
    ['/a/../login/complete', '正規化するとログインの完了'],
  ])('%j（%s）は拒む', (raw) => {
    expect(safeReturnPath(raw)).toBeNull();
  });

  it('ASCII 以外の文字は、パーセントエンコードした形で返す（Location ヘッダーに入れられるように）', () => {
    expect(safeReturnPath('/日本?q=東京#見出し')).toBe('/%E6%97%A5%E6%9C%AC?q=%E6%9D%B1%E4%BA%AC#%E8%A6%8B%E5%87%BA%E3%81%97');
    // すでにエンコードした形は変えない
    expect(safeReturnPath('/%E6%97%A5?q=%E6%9D%B1')).toBe('/%E6%97%A5?q=%E6%9D%B1');
  });

  it('正規化したパスを返す', () => {
    expect(safeReturnPath('/a/../settings')).toBe('/settings');
  });

  it.each([null, undefined])('%j は null', (raw) => {
    expect(safeReturnPath(raw)).toBeNull();
  });
});

describe('loginHref', () => {
  it('戻り先がなければ /login', () => {
    expect(loginHref(null)).toBe('/login');
  });

  it('戻り先を next に入れる (5.6)', () => {
    expect(loginHref('/settings?x=1&y=2')).toBe('/login?next=%2Fsettings%3Fx%3D1%26y%3D2');
    const url = new URL(loginHref('/settings?x=1&y=2'), 'http://localhost');
    expect(url.pathname).toBe('/login');
    expect(url.searchParams.get('next')).toBe('/settings?x=1&y=2');
  });

  it('安全でない戻り先は付けない', () => {
    expect(loginHref('//evil.example')).toBe('/login');
    expect(loginHref('/login/complete')).toBe('/login');
  });
});
