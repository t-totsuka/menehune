// 本文のリンク化（design.md の「linkifyText と PostBody」、5.3、5.4、7.9）。本文を、文字と URL の並びに分ける。
// 対象は http:// か https:// で始まる ASCII の URL だけ。javascript: などのほかのスキームは文字のまま残す。
// 正規表現を使わず、本文を前から 1 回だけ走る（量指定子の入れ子による戻りの DoS を避ける）。
// linkify-it は使わない（design.md の「Technology Stack」）

export type BodySegment = { kind: 'text'; text: string } | { kind: 'url'; url: string };

/** URL としてリンクにする長さの上限。超えた部分は文字のまま描く */
export const MAX_URL_LENGTH = 2048;

const SCHEMES = ['https://', 'http://'] as const;

/** 末尾から外す句読点 */
const TRAILING_MARKS = new Set(['.', ',', ';', ':', '!', '?', "'", '"']);

/**
 * URL に含める ASCII の文字の表（RFC 3986 の非予約の文字、予約の文字と %）。
 * これ以外の文字（日本語、空白、< > " など）で URL を終える
 */
const URL_CHARS = (() => {
  const table = new Uint8Array(128);
  const allowed = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~:/?#[]@!$&'()*+,;=%";
  for (const char of allowed) table[char.charCodeAt(0)] = 1;
  return table;
})();

function isUrlChar(code: number): boolean {
  return code < 128 && URL_CHARS[code] === 1;
}

function schemeAt(body: string, index: number): number {
  for (const scheme of SCHEMES) {
    if (body.startsWith(scheme, index)) return scheme.length;
  }
  return 0;
}

/**
 * start から始まる URL の候補の終わり（含まない）を返す。末尾の句読点と、対になっていない ) ] を外す。
 * 括弧の数は走るときに数えておき、外すときに減らすので、候補の長さに比例する手間で終わる
 */
function urlEnd(body: string, start: number, schemeLength: number): number {
  let end = start + schemeLength;
  let parens = 0;
  let brackets = 0;
  while (end < body.length && isUrlChar(body.charCodeAt(end))) {
    const char = body[end];
    if (char === '(') parens += 1;
    else if (char === ')') parens -= 1;
    else if (char === '[') brackets += 1;
    else if (char === ']') brackets -= 1;
    end += 1;
  }
  const bodyStart = start + schemeLength;
  while (end > bodyStart) {
    const last = body[end - 1] as string;
    if (TRAILING_MARKS.has(last)) {
      end -= 1;
    } else if (last === ')' && parens < 0) {
      parens += 1;
      end -= 1;
    } else if (last === ']' && brackets < 0) {
      brackets += 1;
      end -= 1;
    } else {
      break;
    }
  }
  return end;
}

/** 本文を、文字と URL の並びに分ける。隣り合う文字はまとめ、空の文字は入れない */
export function linkifyText(body: string): BodySegment[] {
  const segments: BodySegment[] = [];
  let textStart = 0;
  const pushText = (end: number) => {
    if (end <= textStart) return;
    const value = body.slice(textStart, end);
    const last = segments.at(-1);
    if (last?.kind === 'text') last.text += value;
    else segments.push({ kind: 'text', text: value });
  };

  let index = 0;
  while (index < body.length) {
    // 先に 1 文字で絞る（h でなければスキームを見ない）
    const schemeLength = body.charCodeAt(index) === 0x68 ? schemeAt(body, index) : 0;
    if (schemeLength === 0) {
      index += 1;
      continue;
    }
    const end = urlEnd(body, index, schemeLength);
    if (end === index + schemeLength) {
      // スキームだけで中身がない。スキームの部分は文字として読み進める
      index += schemeLength;
      continue;
    }
    pushText(index);
    const linkEnd = Math.min(end, index + MAX_URL_LENGTH);
    segments.push({ kind: 'url', url: body.slice(index, linkEnd) });
    // 2,048 文字を超えた部分は、文字のまま残す（その中の URL もリンクにしない）
    textStart = linkEnd;
    index = end;
  }
  pushText(body.length);
  return segments;
}
