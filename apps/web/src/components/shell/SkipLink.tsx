// 本文へのスキップリンク（7.3）。ヘッダーの最初の要素で、フォーカスが当たるまで見えない。
// 移動先の <main id="main-content" tabIndex={-1}> は RootLayout が置く
import styles from './SkipLink.module.css';

export const MAIN_CONTENT_ID = 'main-content';

export function SkipLink({ label }: { label: string }) {
  return (
    <a className={styles.skipLink} href={`#${MAIN_CONTENT_ID}`}>
      {label}
    </a>
  );
}
