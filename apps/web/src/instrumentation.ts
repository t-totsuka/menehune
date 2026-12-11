// サーバの起動時の処理（Next.js の instrumentation）。環境変数を、要求を受ける前に 1 度だけ検査する (1.5)。
// next.config.ts の rewrites は build のときにだけ読まれる（next start は読み直さない）ので、
// 起動時の検査はここで行う。足りなければ起動の時点で止まり、要求の途中で止まることはない
export async function register(): Promise<void> {
  // Edge の実行環境では process.exit などがないので、Node.js のときだけ検査する
  if (process.env['NEXT_RUNTIME'] !== 'nodejs') return;
  const { loadWebEnv } = await import('./env');
  loadWebEnv();
}
