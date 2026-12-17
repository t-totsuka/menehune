import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LOCATION_PRECISION,
  DISPLAY_NAME_MAX_LENGTH,
  LOCATION_PRECISIONS,
  SESSION_COOKIE_NAMES,
  checkDisplayName,
  isLocationPrecision,
  truncateDisplayName,
} from './member';

// 絵文字（サロゲートペア 1 つ = 1 コードポイント）と、結合文字（が = か + U+3099 で 2 コードポイント）
const EMOJI = '🌕';
const COMBINING_GA = 'が';

describe('LOCATION_PRECISIONS', () => {
  it('並びは設定の画面の選択の順で、既定は市区町村 (8.3)', () => {
    expect(LOCATION_PRECISIONS).toEqual(['exact', 'fuzzed-1km', 'municipality', 'prefecture', 'country']);
    expect(DEFAULT_LOCATION_PRECISION).toBe('municipality');
  });

  it.each(['exact', 'fuzzed-1km', 'municipality', 'prefecture', 'country'])('%s は位置の精度の値', (value) => {
    expect(isLocationPrecision(value)).toBe(true);
  });

  it.each([['city'], [''], ['Municipality'], [null], [undefined], [1], [{}]])('%j は位置の精度の値ではない', (value) => {
    expect(isLocationPrecision(value)).toBe(false);
  });
});

describe('checkDisplayName', () => {
  it('上限は 30 文字 (6.3)', () => {
    expect(DISPLAY_NAME_MAX_LENGTH).toBe(30);
  });

  it.each([[''], ['   '], ['\t\n'], ['　　']])('空白だけの %j は empty (6.3)', (raw) => {
    expect(checkDisplayName(raw)).toEqual({ ok: false, reason: 'empty' });
  });

  it('前後の空白を除いた値を返す (6.5)', () => {
    expect(checkDisplayName('  月見 太郎　\n')).toEqual({ ok: true, value: '月見 太郎' });
  });

  it('1 文字は受け入れる', () => {
    expect(checkDisplayName('a')).toEqual({ ok: true, value: 'a' });
  });

  it('30 文字ちょうどは受け入れ、31 文字は too-long (6.3)', () => {
    expect(checkDisplayName('あ'.repeat(30))).toEqual({ ok: true, value: 'あ'.repeat(30) });
    expect(checkDisplayName('あ'.repeat(31))).toEqual({ ok: false, reason: 'too-long' });
  });

  it('前後の空白は文字数に数えない', () => {
    const name = 'a'.repeat(30);
    expect(checkDisplayName(`   ${name}   `)).toEqual({ ok: true, value: name });
  });

  it('絵文字は 1 文字（コードポイント）として数える', () => {
    // UTF-16 では 60 単位だが、コードポイントでは 30
    expect(checkDisplayName(EMOJI.repeat(30))).toEqual({ ok: true, value: EMOJI.repeat(30) });
    expect(checkDisplayName(EMOJI.repeat(31))).toEqual({ ok: false, reason: 'too-long' });
  });

  it('結合文字はコードポイントごとに数える', () => {
    // 15 個で 30 コードポイント、16 個で 32 コードポイント
    expect(checkDisplayName(COMBINING_GA.repeat(15))).toEqual({ ok: true, value: COMBINING_GA.repeat(15) });
    expect(checkDisplayName(COMBINING_GA.repeat(16))).toEqual({ ok: false, reason: 'too-long' });
  });
});

describe('truncateDisplayName', () => {
  it.each([[''], ['   '], ['　']])('空白だけの %j は null', (raw) => {
    expect(truncateDisplayName(raw)).toBeNull();
  });

  it('前後の空白を除き、30 文字以下ならそのまま返す', () => {
    expect(truncateDisplayName('  Taro  ')).toBe('Taro');
    expect(truncateDisplayName('あ'.repeat(30))).toBe('あ'.repeat(30));
  });

  it('前後の空白を除いてから先頭の 30 文字に切る', () => {
    expect(truncateDisplayName(`  ${'a'.repeat(29)}bc  `)).toBe(`${'a'.repeat(29)}b`);
  });

  it('切った末尾に空白が残るときは除く（保存する値と同じ形にする）', () => {
    expect(truncateDisplayName(`${'a'.repeat(29)} bc`)).toBe('a'.repeat(29));
  });

  it('絵文字をサロゲートペアの途中で切らない', () => {
    const result = truncateDisplayName(EMOJI.repeat(31));
    expect(result).toBe(EMOJI.repeat(30));
    expect(result && [...result].length).toBe(30);
  });

  it('結合文字はコードポイントで切る', () => {
    // 16 個（32 コードポイント）を 30 コードポイントに切ると 15 個になる
    expect(truncateDisplayName(COMBINING_GA.repeat(16))).toBe(COMBINING_GA.repeat(15));
  });

  it('切った結果は checkDisplayName を通る', () => {
    const result = truncateDisplayName(`  ${EMOJI.repeat(40)}`);
    expect(result).not.toBeNull();
    expect(checkDisplayName(result ?? '')).toEqual({ ok: true, value: result });
  });
});

describe('SESSION_COOKIE_NAMES', () => {
  it('接頭辞 menehune の名前と、HTTPS 用の __Secure- 付きの名前', () => {
    expect(SESSION_COOKIE_NAMES).toEqual(['menehune.session_token', '__Secure-menehune.session_token']);
  });
});
