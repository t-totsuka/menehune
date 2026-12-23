// 投稿の位置のサービス（design.md「PostLocationService」）：位置の入力の確かめと、保存の差し込み口
// (1.10, 1.12, 1.13, 1.14, 2.5, 2.6, 3.1–3.11, 4.3, 7.1, 7.2, 7.3)。
// 詳細と一覧のための読み出し（forPost、placesFor）は 4.3 で足す。
// 確かめの規則：
//   - 緯度経度の範囲の外は out-of-range（1.13）。「小数 6 桁まで」は窓口の入力のスキーマが確かめる
//   - 区域の判定が far なら far-from-land（1.14）。区域のデータがないときの GeoDataMissingError はそのまま投げる（窓口で 503）
// 保存の規則（差し込み口の中。投稿の行と同じトランザクション）：
//   - 位置を外す指定なら、投稿の位置を消す（天気は ON DELETE CASCADE で一緒に消える）（1.10）
//   - それ以外は、公開位置、地名の写し、時刻帯、選んだ精度と実際の精度を毎回作り直して書く（3.1–3.8、3.11）。
//     「約 1 km」の中心は会員の鍵と地点のマスだけで決まるので、精度だけを変えても同じ円になる（2.6、3.4）
//   - 新しい行か、地点か選んだ精度が前と違えば天気を消し、「国」でなければ取得を待つ行を作る（7.1–7.3）。
//     天気の時刻は投稿の作成の日時（編集でも元の作成の日時）を UTC の正時に切り下げた時刻にする。
//     地点と選んだ精度がどちらも前と同じ（本文だけの編集）なら、天気を保つ
// ログは `location saved` と `location removed` に投稿の id だけを付ける。緯度経度、地名、鍵は出さない（4.3）
import { eq, postLocations, postWeather, type Db } from '@menehune/db';
import {
  isValidLatLon,
  type LatLon,
  type LocationInput,
  type LocationPrecision,
  type PlaceName,
} from '@menehune/shared';
import type { Logger } from '../http/logger';
import type { PostWriteHook } from '../posts/post-store';
import type { GeoLookup } from './geo-lookup';
import { memberFuzzKey, publicPointOf, toPublicLocation, type MemberFuzzKey } from './public-location';
import type { Resolution } from './resolution';
import type { TimeZoneLookup } from './time-zone';

export type PrepareResult =
  | { readonly ok: true; readonly prepared: PreparedLocation | null } // null は位置を外す（1.10）
  | { readonly ok: false; readonly reason: 'out-of-range' | 'far-from-land' };

/** 保存の前の判定の結果 */
export interface PreparedLocation {
  readonly exact: LatLon;
  readonly chosen: LocationPrecision;
  readonly resolution: Exclude<Resolution, { kind: 'far' }>;
}

export interface PreviewResult {
  readonly place: PlaceName;
  readonly effective: LocationPrecision;
  readonly abroad: boolean;
}

export type PreviewOutcome =
  | { readonly ok: true; readonly value: PreviewResult }
  | { readonly ok: false; readonly reason: 'out-of-range' | 'far-from-land' };

export interface PostLocationService {
  /** 位置の入力を確かめ、区域の判定を済ませる。null は位置を外す指定 */
  prepare(input: LocationInput | null): Promise<PrepareResult>;
  /** フォーム用の確かめ。地名、実際の精度、国外かどうかを返す（2.5、3.7、3.8） */
  preview(input: LocationInput): Promise<PreviewOutcome>;
  /**
   * PostWriteHook を作る。memberId はずらしの鍵に使う（投稿者本人）。
   * 天気の時刻には、差し込み口が受け取る投稿の行の createdAt（編集でも元の作成の日時）を使う
   */
  hookFor(memberId: string, prepared: PreparedLocation | null, mode: 'create' | 'update'): PostWriteHook;
}

export interface PostLocationServiceDeps {
  readonly db: Db;
  readonly geo: GeoLookup;
  readonly timeZones: TimeZoneLookup;
  readonly logger: Logger;
  /** LOCATION_FUZZ_SECRET。ログに出さない */
  readonly fuzzSecret: string;
}

const HOUR_MS = 60 * 60 * 1000;

/**
 * preview で公開位置の計算を通すための鍵。preview は地名と実際の精度だけを使い、円の中心は捨てるので、
 * 会員の鍵を作らない（どの鍵でも地名と実際の精度は同じ）
 */
const PREVIEW_KEY = new Uint8Array(32) as MemberFuzzKey;

/** 日時を UTC の正時に切り下げる */
function floorToUtcHour(value: Date): Date {
  return new Date(Math.floor(value.getTime() / HOUR_MS) * HOUR_MS);
}

function sameLatLon(a: LatLon, b: LatLon): boolean {
  return a.latitude === b.latitude && a.longitude === b.longitude;
}

export function createPostLocationService(deps: PostLocationServiceDeps): PostLocationService {
  // deps.db は 4.3 の読み出しで使う。保存は差し込み口が受け取るトランザクションで行う
  const { geo, timeZones, logger, fuzzSecret } = deps;

  /** 範囲と陸からの距離を確かめ、区域の判定を返す */
  async function check(
    input: LocationInput,
  ): Promise<{ ok: true; resolution: Exclude<Resolution, { kind: 'far' }> } | { ok: false; reason: 'out-of-range' | 'far-from-land' }> {
    if (!isValidLatLon(input)) return { ok: false, reason: 'out-of-range' };
    const resolution = await geo.resolve({ latitude: input.latitude, longitude: input.longitude });
    if (resolution.kind === 'far') return { ok: false, reason: 'far-from-land' };
    return { ok: true, resolution };
  }

  /** 投稿の位置を書き、必要なら天気を作り直す */
  async function save(
    tx: Db,
    memberId: string,
    prepared: PreparedLocation,
    mode: 'create' | 'update',
    post: { readonly id: string; readonly createdAt: Date },
    now: Date,
  ): Promise<void> {
    const { exact, chosen, resolution } = prepared;
    const domestic = resolution.kind === 'domestic';
    // 時刻帯は公開位置の点で決めるので、先に点を作る（時刻帯は公開位置の点と地名に影響しない）
    const location = toPublicLocation({ exact, chosen, resolution, key: memberFuzzKey(fuzzSecret, memberId), timeZone: '' });
    const publicPoint = publicPointOf(location);
    const timeZone = publicPoint === null ? null : timeZones.timeZoneAt(publicPoint, domestic);
    const { place } = location;

    const values = {
      exact: { latitude: exact.latitude, longitude: exact.longitude },
      chosenPrecision: chosen,
      effectivePrecision: location.effective,
      publicPoint,
      areaCode: location.effective === 'municipality' || location.effective === 'prefecture' ? location.areaCode : null,
      countryCode: place.country.code,
      countryNameJa: place.country.ja,
      countryNameEn: place.country.en,
      prefectureCode: place.prefecture?.code ?? null,
      prefectureName: place.prefecture?.ja ?? null,
      municipalityName: place.municipality,
      timeZone,
      updatedAt: now,
    };

    // 作成のときは前の行がない。編集のときは、投稿の行を UPDATE で押さえたトランザクションの中で読む
    const [existing] =
      mode === 'create'
        ? []
        : await tx
            .select({ exact: postLocations.exact, chosenPrecision: postLocations.chosenPrecision })
            .from(postLocations)
            .where(eq(postLocations.postId, post.id));

    if (existing) {
      await tx.update(postLocations).set(values).where(eq(postLocations.postId, post.id));
    } else {
      await tx.insert(postLocations).values({ postId: post.id, ...values });
    }

    // 地点と選んだ精度がどちらも前と同じなら、天気を保つ（本文だけの編集）
    const unchanged = existing !== undefined && sameLatLon(existing.exact, exact) && existing.chosenPrecision === chosen;
    if (!unchanged) {
      await tx.delete(postWeather).where(eq(postWeather.postId, post.id));
      // 「国」は天気を作らない（7.3）
      if (publicPoint !== null) {
        await tx.insert(postWeather).values({
          postId: post.id,
          status: 'pending',
          observedAt: floorToUtcHour(post.createdAt),
          requestedAt: now,
          nextAttemptAt: now,
          attempts: 0,
        });
      }
    }
    logger.info('location saved', { postId: post.id });
  }

  return {
    async prepare(input) {
      if (input === null) return { ok: true, prepared: null };
      const checked = await check(input);
      if (!checked.ok) return checked;
      return {
        ok: true,
        prepared: {
          exact: { latitude: input.latitude, longitude: input.longitude },
          chosen: input.precision,
          resolution: checked.resolution,
        },
      };
    },

    async preview(input) {
      const checked = await check(input);
      if (!checked.ok) return checked;
      const { resolution } = checked;
      const domestic = resolution.kind === 'domestic';
      // 地名と実際の精度は、保存と同じ公開位置の計算から取る（円の中心と時刻帯は使わない）
      const location = toPublicLocation({
        exact: { latitude: input.latitude, longitude: input.longitude },
        chosen: input.precision,
        resolution,
        key: PREVIEW_KEY,
        timeZone: '',
      });
      return { ok: true, value: { place: location.place, effective: location.effective, abroad: !domestic } };
    },

    hookFor(memberId, prepared, mode) {
      return async (tx, post, now) => {
        if (prepared !== null) {
          await save(tx, memberId, prepared, mode, post, now);
          return;
        }
        // 作成のときは消すものがない
        if (mode === 'create') return;
        const removed = await tx
          .delete(postLocations)
          .where(eq(postLocations.postId, post.id))
          .returning({ postId: postLocations.postId });
        if (removed.length > 0) logger.info('location removed', { postId: post.id });
      };
    },
  };
}
