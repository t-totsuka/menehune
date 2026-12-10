'use client';
// 最後の手段のエラーのページ（design.md の「ErrorPage」、10.2）。RootLayout 自体が失敗したときだけ、
// RootLayout の代わりに描かれる。辞書や言語の決定も失敗しているかもしれないので、この 1 ファイルだけは
// 辞書を使わず、日英の固定の文を出す（手順書に書く例外）。文は辞書の error.server と error.back-to-top と同じ
import '@menehune/design-tokens/tokens.css';
import '../styles/base.css';

export default function GlobalError(props: { error: unknown; retry: () => void; reset: () => void }) {
  void props; // 使わない：エラーの詳細は出さず、開き直しは普通のリンクで行う
  return (
    <html lang="ja">
      <body>
        <main className="l-container l-stack">
          <title>星と暦 / Stars &amp; Almanac</title>
          <h1>サーバでエラーが起きました。時間をおいてもう一度お試しください。</h1>
          <p lang="en">Something went wrong on the server. Please try again later.</p>
          <p>
            {/* next/link はルータに頼るので、普通のリンクでページを開き直す */}
            <a href="/">
              トップページへ / <span lang="en">Go to the top page</span>
            </a>
          </p>
        </main>
      </body>
    </html>
  );
}
