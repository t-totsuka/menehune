// はみ出しと抜けた文言の検査（モック集の tests/helpers/layout-checks.mjs を移したもの。7.10）。
// どの関数も page.evaluate() に渡してブラウザの中で実行するので、関数の外（このモジュールの
// 変数や import）を参照してはいけない。使い方：await page.evaluate(pageHorizontalOverflow)
//
// 文字のはみ出しの判定（collectLayoutIssues）。「文字の要素」は、空白でない直下のテキストノードを
// 1 つ以上持つ、描画されている要素。文字の範囲は、それらのテキストノードの client rect の和
// （Range#getClientRects）、つまり要素の箱ではなく、文字が実際に置かれた場所。要素ごとに最初に
// 当てはまった 1 件だけを報告する：
//   clipped-by-self      overflow-x/y が hidden か clip で、scrollWidth/Height が client の大きさを超える
//                        （切り取りと text-overflow: ellipsis を含む）
//   escapes-own-box      文字が要素の border box の左右からはみ出す（overflow は visible）。隣に重なって描かれる
//   clipped-by-ancestor  文字が、overflow-x が hidden か clip の最も近い祖先の padding box からはみ出す
//   outside-viewport     文字が画面の左右の端からはみ出す
//   outside-svg          SVG の <text>/<tspan> が、その <svg>（はみ出しを切り取る）からはみ出す
// 見るのは横の向きだけ。行の高さを詰めると、文字の範囲（フォントの content area）は縦に行の箱を
// 超えるのが普通なので、縦の切り取りはスクロールの大きさ（clipped-by-self）だけで判定する。
// 次は報告しない（わざとか、見えないもの）：
//   - [data-decor] の装飾、[hidden]、display: none、visibility: hidden の中身
//   - 視覚的に隠した文字（自分か祖先に、overflow が visible でない幅か高さが 1px 以下の要素がある、
//     または clip-path: inset(50%)）。スクリーンリーダー向けの隠し方
//   - スクロールする箱（overflow-x が auto か scroll）の中の文字。スクロールすれば届く。スクロールする
//     箱そのものは、ページ全体のスクロールの検査と、自分の置き場所の検査の対象のまま
// 1px までの差は、小数のピクセルの丸めとして許す

export interface LayoutIssue {
  kind: 'clipped-by-self' | 'escapes-own-box' | 'clipped-by-ancestor' | 'outside-viewport' | 'outside-svg';
  // 要素の id（なければ ''）
  id: string;
  // 場所の短い説明：近くの祖先 > tag#id.class
  selector: string;
  // 要素の自分の文字（先頭の 60 文字）
  text: string;
  // 測った数値
  detail: string;
}

// ページが横にスクロールする量（ピクセル。スクロールしなければ 0）
export function pageHorizontalOverflow(): number {
  const root = document.documentElement;
  return Math.max(0, root.scrollWidth - root.clientWidth);
}

// はみ出している文字の要素を一覧にする（判定は上の説明のとおり）
export function collectLayoutIssues(): LayoutIssue[] {
  const TOL = 1;
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'TITLE']);
  const viewportWidth = document.documentElement.clientWidth;
  const issues: LayoutIssue[] = [];

  const label = (el: Element): string => {
    const cls =
      typeof el.className === 'string' && el.className.trim()
        ? `.${el.className.trim().split(/\s+/).join('.')}`
        : '';
    return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${cls}`;
  };
  const describe = (el: Element): string => {
    // 親を 2 つまでと、その先で最も近い id 付きの要素を並べ、画面のどこの文字かがわかるようにする
    const chain = [label(el)];
    let a = el.parentElement;
    for (let i = 0; i < 2 && a && a !== document.body; i += 1, a = a.parentElement) {
      chain.unshift(label(a));
    }
    for (; a && a !== document.body; a = a.parentElement) {
      if (a.id) {
        chain.unshift(`${label(a)} …`);
        break;
      }
    }
    return chain.join(' > ');
  };
  const px = (n: number): number => Math.round(n * 10) / 10;

  const isVisuallyHidden = (el: Element): boolean => {
    for (let a: Element | null = el; a && a !== document.body; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.clipPath.startsWith('inset(50%')) return true;
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
        const r = a.getBoundingClientRect();
        if (r.width <= 1 || r.height <= 1) return true;
      }
    }
    return false;
  };

  // 空白でないテキストノードを、親の要素ごとにまとめる
  const byElement = new Map<Element, Text[]>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n as Text;
    const el = text.parentElement;
    if (!el || SKIP_TAGS.has(el.tagName) || !/\S/.test(text.data)) continue;
    const list = byElement.get(el);
    if (list) list.push(text);
    else byElement.set(el, [text]);
  }

  for (const [el, texts] of byElement) {
    if (el.closest('[data-decor], [hidden]')) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility !== 'visible' || el.getClientRects().length === 0) continue;
    if (isVisuallyHidden(el)) continue;

    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    const range = document.createRange();
    for (const t of texts) {
      range.selectNodeContents(t);
      for (const r of range.getClientRects()) {
        if (r.width <= 0 || r.height <= 0) continue;
        left = Math.min(left, r.left);
        right = Math.max(right, r.right);
        top = Math.min(top, r.top);
        bottom = Math.max(bottom, r.bottom);
      }
    }
    if (left === Infinity) continue;

    const text = texts
      .map((t) => t.data)
      .join('')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60);
    const report = (kind: LayoutIssue['kind'], detail: string) =>
      issues.push({ kind, id: el.id, selector: describe(el), text, detail });
    const span = `text x ${px(left)}..${px(right)}`;

    if (el instanceof SVGElement) {
      const svg = el instanceof SVGSVGElement ? el : el.ownerSVGElement;
      if (!svg) continue;
      const box = svg.getBoundingClientRect();
      if (
        left < box.left - TOL ||
        right > box.right + TOL ||
        top < box.top - TOL ||
        bottom > box.bottom + TOL
      ) {
        report(
          'outside-svg',
          `${span}, y ${px(top)}..${px(bottom)} vs svg x ${px(box.left)}..${px(box.right)}, y ${px(box.top)}..${px(box.bottom)}`,
        );
      }
      continue;
    }

    const clipsX = cs.overflowX === 'hidden' || cs.overflowX === 'clip';
    const clipsY = cs.overflowY === 'hidden' || cs.overflowY === 'clip';
    if (
      (clipsX && el.scrollWidth > el.clientWidth + TOL) ||
      (clipsY && el.scrollHeight > el.clientHeight + TOL)
    ) {
      report(
        'clipped-by-self',
        `scroll ${el.scrollWidth}x${el.scrollHeight} > client ${el.clientWidth}x${el.clientHeight} (overflow ${cs.overflowX} ${cs.overflowY}${cs.textOverflow === 'ellipsis' ? ', ellipsis' : ''})`,
      );
      continue;
    }

    const own = el.getBoundingClientRect();
    if (cs.overflowX === 'visible' && (left < own.left - TOL || right > own.right + TOL)) {
      report('escapes-own-box', `${span} vs box x ${px(own.left)}..${px(own.right)}`);
      continue;
    }

    let inScroller = cs.overflowX === 'auto' || cs.overflowX === 'scroll';
    let clipped = false;
    for (
      let a = el.parentElement;
      a && !inScroller && a !== document.documentElement;
      a = a.parentElement
    ) {
      const acs = getComputedStyle(a);
      if (acs.overflowX === 'auto' || acs.overflowX === 'scroll') {
        inScroller = true;
        break;
      }
      if (acs.overflowX === 'hidden' || acs.overflowX === 'clip') {
        const r = a.getBoundingClientRect();
        const padLeft = r.left + a.clientLeft;
        const padRight = padLeft + a.clientWidth;
        if (left < padLeft - TOL || right > padRight + TOL) {
          report('clipped-by-ancestor', `${span} vs ${label(a)} x ${px(padLeft)}..${px(padRight)}`);
          clipped = true;
        }
        break;
      }
    }
    if (clipped || inScroller) continue;

    if (left < -TOL || right > viewportWidth + TOL) {
      report('outside-viewport', `${span} vs viewport 0..${viewportWidth}`);
    }
  }
  return issues;
}

// 抜けたキーの目印（⟦key⟧。@menehune/i18n の translate が出す）を、題名、文字（隠れたものも）、
// 属性の値から探し、「場所: 値」の文字列の一覧にする
export function collectMissingKeyMarkers(): string[] {
  const MARK = '⟦';
  const out: string[] = [];
  const label = (el: Element): string => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}`;
  if (document.title.includes(MARK)) out.push(`title: ${document.title}`);
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const data = (n as Text).data;
    if (data.includes(MARK)) {
      out.push(`${n.parentElement ? label(n.parentElement) : '#text'}: ${data.trim()}`);
    }
  }
  for (const el of document.querySelectorAll('*')) {
    for (const attr of el.attributes) {
      if (attr.value.includes(MARK)) out.push(`${label(el)} ${attr.name}="${attr.value}"`);
    }
  }
  return out;
}
