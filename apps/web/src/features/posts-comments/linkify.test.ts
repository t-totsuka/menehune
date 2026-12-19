import { describe, expect, it } from 'vitest';
import { linkifyText, MAX_URL_LENGTH, type BodySegment } from './linkify';

const text = (value: string): BodySegment => ({ kind: 'text', text: value });
const url = (value: string): BodySegment => ({ kind: 'url', url: value });

describe('linkifyText (5.3, 5.4, 7.9)', () => {
  it('URL のない本文は 1 つの文字の並びにする', () => {
    expect(linkifyText('今日は晴れ。\n星がよく見えた')).toEqual([text('今日は晴れ。\n星がよく見えた')]);
  });

  it('空の本文は空の並びにする', () => {
    expect(linkifyText('')).toEqual([]);
  });

  it('http と https の URL を取り出し、前後を文字のまま残す', () => {
    expect(linkifyText('see http://example.com/a and https://example.org/b?x=1#top end')).toEqual([
      text('see '),
      url('http://example.com/a'),
      text(' and '),
      url('https://example.org/b?x=1#top'),
      text(' end'),
    ]);
  });

  it('本文の先頭と末尾の URL も取り出す', () => {
    expect(linkifyText('https://example.com')).toEqual([url('https://example.com')]);
  });

  it('非予約の文字、予約の文字、% を URL に含める', () => {
    const value = "https://example.com/a-b_c.d~e/:@!$&'()*+,;=?q=%E6%98%9F#f[1]";
    expect(linkifyText(value)).toEqual([url(value)]);
  });

  describe('日本語の直前と直後', () => {
    it('日本語の直後から始まり、日本語の直前で終わる', () => {
      expect(linkifyText('詳しくはhttps://example.com/pathを見てください')).toEqual([
        text('詳しくは'),
        url('https://example.com/path'),
        text('を見てください'),
      ]);
    });

    it('全角の句読点と括弧で終わる', () => {
      expect(linkifyText('（https://example.com/a）、https://example.com/b。')).toEqual([
        text('（'),
        url('https://example.com/a'),
        text('）、'),
        url('https://example.com/b'),
        text('。'),
      ]);
    });

    it('空白と改行で終わる', () => {
      expect(linkifyText('https://a.example\nhttps://b.example\tc')).toEqual([
        url('https://a.example'),
        text('\n'),
        url('https://b.example'),
        text('\tc'),
      ]);
    });

    it('全角の空白で終わる', () => {
      expect(linkifyText('https://a.example\u3000次')).toEqual([url('https://a.example'), text('\u3000次')]);
    });
  });

  describe('末尾の句読点', () => {
    it.each(['.', ',', ';', ':', '!', '?', "'", '"'])('末尾の %s を外す', (mark) => {
      expect(linkifyText(`https://example.com/a${mark}`)).toEqual([url('https://example.com/a'), text(mark)]);
    });

    it('続けて並んだ句読点もまとめて外す', () => {
      expect(linkifyText('見て https://example.com/a?!.')).toEqual([text('見て '), url('https://example.com/a'), text('?!.')]);
    });

    it('途中の句読点は外さない', () => {
      expect(linkifyText('https://example.com/a.b,c;d?e=1')).toEqual([url('https://example.com/a.b,c;d?e=1')]);
    });
  });

  describe('閉じ括弧', () => {
    it('対になっていない ) を外す', () => {
      expect(linkifyText('(see https://example.com/a)')).toEqual([text('(see '), url('https://example.com/a'), text(')')]);
    });

    it('対になっている ) は残す', () => {
      expect(linkifyText('https://en.wikipedia.org/wiki/Moon_(disambiguation)')).toEqual([
        url('https://en.wikipedia.org/wiki/Moon_(disambiguation)'),
      ]);
    });

    it('対になっている ) は残し、そのあとの対になっていない ) と句読点を外す', () => {
      expect(linkifyText('(https://example.com/a_(b)).')).toEqual([text('('), url('https://example.com/a_(b)'), text(').')]);
    });

    it('対になっていない ] を外し、対になっている ] は残す', () => {
      expect(linkifyText('[https://example.com/a]')).toEqual([text('['), url('https://example.com/a'), text(']')]);
      expect(linkifyText('https://example.com/?a[0]=1')).toEqual([url('https://example.com/?a[0]=1')]);
    });

    it('句読点と閉じ括弧が混ざっていても外す', () => {
      expect(linkifyText('(https://example.com/a.)')).toEqual([text('('), url('https://example.com/a'), text('.)')]);
    });
  });

  describe('http と https のほかは取り出さない', () => {
    it('javascript: を無視する', () => {
      expect(linkifyText('javascript:alert(1)')).toEqual([text('javascript:alert(1)')]);
    });

    it('javascript: のあとに続く http の URL だけを取り出す（href は必ず http か https で始まる）', () => {
      const segments = linkifyText('javascript:location="https://example.com"');
      expect(segments).toEqual([text('javascript:location="'), url('https://example.com'), text('"')]);
      for (const segment of segments) {
        if (segment.kind === 'url') expect(segment.url).toMatch(/^https?:\/\//u);
      }
    });

    it.each(['data:text/html,<script>alert(1)</script>', 'ftp://example.com/a', 'mailto:a@example.com', 'vbscript:msgbox', '//example.com/a'])(
      '%s を取り出さない',
      (value) => {
        expect(linkifyText(value)).toEqual([text(value)]);
      },
    );

    it('スキームだけで中身のないものは取り出さない', () => {
      expect(linkifyText('http:// と https://')).toEqual([text('http:// と https://')]);
      expect(linkifyText('https://.)')).toEqual([text('https://.)')]);
    });

    it('大文字のスキームは取り出さない', () => {
      expect(linkifyText('HTTPS://example.com')).toEqual([text('HTTPS://example.com')]);
    });

    it('< と > と " で URL を終える', () => {
      expect(linkifyText('<https://example.com/a>"x')).toEqual([text('<'), url('https://example.com/a'), text('>"x')]);
    });
  });

  describe('2,048 文字の上限', () => {
    const base = 'https://example.com/';

    it('上限は 2,048 文字', () => {
      expect(MAX_URL_LENGTH).toBe(2048);
    });

    it('ちょうど 2,048 文字の URL は丸ごとリンクにする', () => {
      const value = base + 'a'.repeat(MAX_URL_LENGTH - base.length);
      expect(value).toHaveLength(2048);
      expect(linkifyText(`${value} x`)).toEqual([url(value), text(' x')]);
    });

    it('2,048 文字を超えた部分は、文字のまま残す', () => {
      const value = base + 'a'.repeat(MAX_URL_LENGTH - base.length) + 'bcd';
      expect(linkifyText(`前${value}後`)).toEqual([text('前'), url(value.slice(0, 2048)), text('bcd後')]);
    });

    it('超えた部分に http の URL があっても、リンクにしない', () => {
      const value = base + 'a'.repeat(MAX_URL_LENGTH) + 'https://example.org';
      const segments = linkifyText(value);
      expect(segments).toEqual([url(value.slice(0, 2048)), text(value.slice(2048))]);
    });
  });

  describe('線形の時間', () => {
    // 遅い正規表現が戻りを繰り返しやすい形を並べる。10,000 文字は本文の上限の長さ
    const repeatTo = (unit: string, n: number): string => unit.repeat(Math.ceil(n / unit.length));
    const adversarial: Record<string, (n: number) => string> = {
      'URL の文字の長い並び': (n) => `https://${'a'.repeat(n)}`,
      '末尾の句読点の長い並び': (n) => `https://a${'.'.repeat(n)}`,
      '対になっていない閉じ括弧の長い並び': (n) => `https://a${')'.repeat(n)}`,
      '開き括弧の長い並び': (n) => `https://a${'('.repeat(n)}!`,
      'スキームのなりかけの繰り返し': (n) => repeatTo('https:/', n),
      'h の繰り返し': (n) => 'h'.repeat(n),
      '短い URL の繰り返し': (n) => repeatTo('https://a.b ', n),
      '日本語と URL の交互': (n) => repeatTo('あhttps://a', n),
    };

    const fastest = (input: string, runs: number): number => {
      let best = Number.POSITIVE_INFINITY;
      for (let i = 0; i < runs; i += 1) {
        const startedAt = performance.now();
        linkifyText(input);
        best = Math.min(best, performance.now() - startedAt);
      }
      return best;
    };

    it.each(Object.entries(adversarial))('%s：10,000 文字がすぐ終わる', (_name, make) => {
      const input = make(10_000);
      expect(input.length).toBeGreaterThanOrEqual(10_000);
      // 線形なら 1 ミリ秒ほど。2 乗の時間なら 10,000 文字で 1 億回の手間になり、余裕のある上限も超える
      expect(fastest(input, 5)).toBeLessThan(100);
    });

    it.each(Object.entries(adversarial))('%s：200,000 文字でも上限の中で終わる（2 乗の時間なら終わらない）', (_name, make) => {
      const input = make(200_000);
      expect(fastest(input, 3)).toBeLessThan(1000);
    });
  });
});
