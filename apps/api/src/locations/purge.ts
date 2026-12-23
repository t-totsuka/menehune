// 位置と天気の消去の手順（design.md「LocationPurgeStep」）。定期的な処理（posts/maintenance.ts）に差し込み、
// 本文の消去と同じトランザクション、同じ基準（cutoffs.content。削除から 180 日）で呼ばれる（10.2）。1 回の実行で次を行う
//   1. 削除の日時が cutoffs.content より前の投稿の post_locations を消す。
//      post_weather は post_locations への外部キーの ON DELETE CASCADE で一緒に消える（スキーマの結合テストで確かめている）
//   2. 取ってから 7 日を過ぎた weather_observations を消す（使い回しは短い期間だけでよい。個人と結び付かない）
// 返す件数は 1. で消した post_locations の行の数（maintenance done に locations として出る）。
// 2. の行は個人の投稿の消去ではないので数えない（件数を混ぜると 10.2 の消去の数として読めなくなる）。
// どちらも条件つきの DELETE なので、何度動いても同じ結果になる。投稿の行（posts）は消さない（070 の論理削除）
import { inArray, lt, postLocations, posts, weatherObservations } from '@menehune/db';
import type { MaintenanceStep } from '../posts/maintenance';

const DAY_MS = 24 * 60 * 60 * 1000;

/** maintenance done のログで件数に付ける名前（notices、posts、comments とは別の名前） */
export const LOCATION_PURGE_STEP_NAME = 'locations';
/** 天気の使い回しを残す日数（取ってから） */
export const WEATHER_OBSERVATION_RETENTION_DAYS = 7;

export const locationPurgeStep: MaintenanceStep = {
  name: LOCATION_PURGE_STEP_NAME,
  async run(tx, cutoffs, now) {
    const expiredPosts = tx.select({ id: posts.id }).from(posts).where(lt(posts.deletedAt, cutoffs.content));
    const removed = await tx
      .delete(postLocations)
      .where(inArray(postLocations.postId, expiredPosts))
      .returning({ postId: postLocations.postId });
    const observationCutoff = new Date(now.getTime() - WEATHER_OBSERVATION_RETENTION_DAYS * DAY_MS);
    await tx.delete(weatherObservations).where(lt(weatherObservations.fetchedAt, observationCutoff));
    return removed.length;
  },
};
