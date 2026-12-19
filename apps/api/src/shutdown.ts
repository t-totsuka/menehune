// 終わるときの処理（server.ts が SIGTERM と SIGINT で呼ぶ）。次の順に進めて、0 で終わる
//   1. 定期的な処理（MaintenanceJob）のタイマーを止める。これより後に新しい回は始まらない
//   2. HTTP の受け付けを閉じ、答えている途中の要求が終わるのを待つ
//   3. DB を閉じる
// 定期的な処理の途中の回は待たない（stop() は動いている回を待たない）。DB を閉じると途中の回のトランザクションは失敗して戻り、
// maintenance failed のログが出る。消す処理は冪等なので、次の起動の 1 回目でやり直される
// 2 つ目の合図（SIGTERM のあとの SIGINT など）では、重ねて動かず、1 つ目の処理の終わりを待つ
import type { Logger } from './http/logger';
import type { MaintenanceJob } from './posts/maintenance';

export interface ShutdownDeps {
  logger: Logger;
  maintenance: Pick<MaintenanceJob, 'stop'>;
  closeServer: () => Promise<void>;
  closeDb: () => Promise<void>;
  exit: (code: number) => void;
}

export function createShutdown(deps: ShutdownDeps): (signal: string) => Promise<void> {
  let pending: Promise<void> | null = null;
  return (signal) => {
    pending ??= (async () => {
      deps.logger.info('shutting down', { signal });
      deps.maintenance.stop();
      try {
        await deps.closeServer();
        await deps.closeDb();
      } catch (err) {
        deps.logger.error('shutdown failed', { err });
      }
      deps.exit(0);
    })();
    return pending;
  };
}
