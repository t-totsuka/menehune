// 差し込み口（design.md の「ViewerSeam」）の共通の処理。機能の不具合で共通レイアウトの表示を止めないよう、
// 失敗したら既定の値を返す。原因はサーバのログにだけ出す
export async function withFallback<T>(name: string, read: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await read();
  } catch (err) {
    console.error(`[seam] ${name} failed; using the default`, err);
    return fallback;
  }
}
