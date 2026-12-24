// 投稿の位置のサービス（design.md「PostLocationService」）：位置の入力の確かめと、保存の差し込み口
// (1.10, 1.12, 1.13, 1.14, 2.5, 2.6, 3.1–3.11, 4.3, 7.1, 7.2, 7.3)。
// 詳細と一覧のための読み出し（forPost、placesFor）(4.1, 4.2, 7.3, 9.1–9.3, 10.1)。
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
// 読み出しの規則：
//   - 地点（exact）と選んだ精度は、本人のときだけ own に入れる。本人でなければ own の欄そのものを置かない（4.1）
//   - ほかの欄は公開位置（public_point、区域のコード、地名の写し、時刻帯）から作った値だけ（4.2）
//   - 「国」は天気を null にする（7.3）。一覧には地名の材料だけを返す（9.1–9.3）
//   - 削除済みの投稿の位置と地名は、窓口が渡しても返さない（10.1）
// ログは `location saved` と `location removed` に投稿の id だけを付ける。緯度経度、地名、鍵は出さない（4.3）
import { and, eq, inArray, isNull, postLocations, posts, postWeather, type Db } from '@menehune/db';
import {
  FUZZ_RADIUS_METERS,
  isValidLatLon,
  type LatLon,
  type LocationInput,
  type LocationPrecision,
  type PlaceName,
  type PublicLocation,
  type WeatherCondition,
  type WeatherView,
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

/** 本人にだけ返す、地点と選んだ精度（4.1） */
export type OwnLocation = LatLon & { readonly precision: LocationPrecision };

/** 詳細の位置。own は本人のときだけ置き、本人でなければ欄そのものがない（4.1） */
export interface PostLocationView {
  readonly public: PublicLocation;
  /** 「国」は null（7.3） */
  readonly weather: WeatherView | null;
  readonly own?: OwnLocation;
}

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
  /** 詳細（070 の判定で visible のときだけ呼ぶ）。位置がないか、投稿が削除済みなら null */
  forPost(postId: string, isAuthor: boolean): Promise<PostLocationView | null>;
  /** 一覧の地名（削除済みでない投稿の id だけを渡す）。位置がない投稿と削除済みの投稿は入れない。問い合わせは 1 回 */
  placesFor(postIds: readonly string[]): Promise<ReadonlyMap<string, PlaceName>>;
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

/** 小数 digits 桁に丸める（-0 を返さない） */
function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  return rounded === 0 ? 0 : rounded;
}

/** 地名の材料の列（一覧と詳細で同じものを読む） */
const placeColumns = {
  countryCode: postLocations.countryCode,
  countryNameJa: postLocations.countryNameJa,
  countryNameEn: postLocations.countryNameEn,
  prefectureCode: postLocations.prefectureCode,
  prefectureName: postLocations.prefectureName,
  municipalityName: postLocations.municipalityName,
};

interface PlaceRow {
  readonly countryCode: string;
  readonly countryNameJa: string;
  readonly countryNameEn: string;
  readonly prefectureCode: string | null;
  readonly prefectureName: string | null;
  readonly municipalityName: string | null;
}

/** 地名の写しから地名の材料を作る。欄の有無は保存のときに実際の精度で決めてある（3.8） */
function placeOf(row: PlaceRow): PlaceName {
  return {
    country: { code: row.countryCode, ja: row.countryNameJa, en: row.countryNameEn },
    prefecture: row.prefectureCode !== null && row.prefectureName !== null ? { code: row.prefectureCode, ja: row.prefectureName } : null,
    municipality: row.municipalityName,
  };
}

function sameLatLon(a: LatLon, b: LatLon): boolean {
  return a.latitude === b.latitude && a.longitude === b.longitude;
}

export function createPostLocationService(deps: PostLocationServiceDeps): PostLocationService {
  // deps.db は読み出しで使う。保存は差し込み口が受け取るトランザクションで行う
  const { db, geo, timeZones, logger, fuzzSecret } = deps;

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

    // 作成のときは前の行がない。編集のときは、投稿の行を UPDATE で押さえたトランザクションの中で読む
    const [existing] =
      mode === 'create'
        ? []
        : await tx
            .select({ exact: postLocations.exact, chosenPrecision: postLocations.chosenPrecision })
            .from(postLocations)
            .where(eq(postLocations.postId, post.id));

    // 地点と選んだ精度がどちらも前と同じ（本文だけの編集）なら、保存した公開位置、地名の写し、天気を保つ。
    // あとで区域のデータを更新しても地名を変えず（3.11）、ずらしの鍵を替えても円を動かさない（3.4）。天気も保つ（7.2）
    if (existing !== undefined && sameLatLon(existing.exact, exact) && existing.chosenPrecision === chosen) {
      await tx.update(postLocations).set({ updatedAt: now }).where(eq(postLocations.postId, post.id));
      logger.info('location saved', { postId: post.id });
      return;
    }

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

    if (existing) {
      await tx.update(postLocations).set(values).where(eq(postLocations.postId, post.id));
    } else {
      await tx.insert(postLocations).values({ postId: post.id, ...values });
    }

    // 地点か選んだ精度が変わったので、天気を作り直す（7.2）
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

    async forPost(postId, isAuthor) {
      // 位置、天気、投稿が削除済みでないことを 1 回で読む（天気は「国」では行がない）
      const [row] = await db
        .select({
          exact: postLocations.exact,
          chosenPrecision: postLocations.chosenPrecision,
          effectivePrecision: postLocations.effectivePrecision,
          publicPoint: postLocations.publicPoint,
          areaCode: postLocations.areaCode,
          timeZone: postLocations.timeZone,
          ...placeColumns,
          weatherStatus: postWeather.status,
          observedAt: postWeather.observedAt,
          condition: postWeather.condition,
          temperatureC: postWeather.temperatureC,
          humidityPercent: postWeather.humidityPercent,
          windSpeedMs: postWeather.windSpeedMs,
        })
        .from(postLocations)
        .innerJoin(posts, eq(posts.id, postLocations.postId))
        .leftJoin(postWeather, eq(postWeather.postId, postLocations.postId))
        .where(and(eq(postLocations.postId, postId), isNull(posts.deletedAt)));
      if (!row) return null;

      const location = publicLocationOf(row);
      const weather = location.effective === 'country' ? null : weatherViewOf(row);
      const view: PostLocationView = { public: location, weather };
      if (!isAuthor) return view;
      return { ...view, own: { latitude: row.exact.latitude, longitude: row.exact.longitude, precision: row.chosenPrecision } };
    },

    async placesFor(postIds) {
      const places = new Map<string, PlaceName>();
      if (postIds.length === 0) return places;
      const rows = await db
        .select({ postId: postLocations.postId, ...placeColumns })
        .from(postLocations)
        .innerJoin(posts, eq(posts.id, postLocations.postId))
        .where(and(inArray(postLocations.postId, [...postIds]), isNull(posts.deletedAt)));
      for (const row of rows) places.set(row.postId, placeOf(row));
      return places;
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

/** 詳細の行の、公開位置の部分。地点（exact）は読まない */
interface PublicRow extends PlaceRow {
  readonly chosenPrecision: LocationPrecision;
  readonly effectivePrecision: LocationPrecision;
  readonly publicPoint: LatLon | null;
  readonly areaCode: string | null;
  readonly timeZone: string | null;
}

/** 保存した行から公開位置を作り直す（4.2）。値は公開位置の列と地名の写しだけから取る */
function publicLocationOf(row: PublicRow): PublicLocation {
  const place = placeOf(row);
  // 国内かどうか（列は持たない。design の「国内かどうかの推定」）：国内の判定なら、「国」でないかぎり都道府県の写しがある。
  // 都道府県の写しがなければ、国外の読み替え（選んだ精度と違う）なら国外、そうでなければ国のコードが JP のときを国内とみなす
  // （国外の JP と判定された点は、どの精度でも国内とみなす。天気の処理と同じ扱い）
  const domestic =
    row.prefectureCode !== null || (row.chosenPrecision === row.effectivePrecision && row.countryCode === 'JP');
  const { effectivePrecision: effective, publicPoint, areaCode, timeZone } = row;

  if (effective === 'country') return { effective, countryCode: row.countryCode, place, domestic };
  // 「国」でなければ、公開位置の点と時刻帯がある（表の検査と保存の規則）
  if (publicPoint === null || timeZone === null) throw new Error('post location has no public point');
  const point = { latitude: publicPoint.latitude, longitude: publicPoint.longitude };
  switch (effective) {
    case 'exact':
      return { effective, point, place, domestic, timeZone };
    case 'fuzzed-1km':
      return { effective, center: point, radiusMeters: FUZZ_RADIUS_METERS, place, domestic, timeZone };
    case 'municipality':
    case 'prefecture':
      if (areaCode === null) throw new Error('post location has no area code');
      return { effective, areaCode, point, place, domestic: true, timeZone: 'Asia/Tokyo' };
  }
}

/** 詳細の行の、天気の部分（left join なので、行がなければすべて null） */
interface WeatherRow {
  readonly weatherStatus: 'pending' | 'available' | 'unavailable' | null;
  readonly observedAt: Date | null;
  readonly condition: WeatherCondition | null;
  readonly temperatureC: number | null;
  readonly humidityPercent: number | null;
  readonly windSpeedMs: number | null;
}

/** 天気の行から表示の状態を作る。取得済みの値は桁をそろえる（7.4） */
function weatherViewOf(row: WeatherRow): WeatherView | null {
  const { weatherStatus: status } = row;
  if (status === null) return null;
  if (status !== 'available') return { status };
  const { condition, observedAt, temperatureC, humidityPercent, windSpeedMs } = row;
  // 取得済みなら値がそろう（表の検査と天気の処理の規則）
  if (condition === null || observedAt === null || temperatureC === null || humidityPercent === null || windSpeedMs === null) {
    throw new Error('available weather has missing values');
  }
  return {
    status,
    condition,
    temperatureC: roundTo(temperatureC, 1),
    humidityPercent: Math.round(humidityPercent),
    windSpeedMs: roundTo(windSpeedMs, 1),
    observedAt: observedAt.toISOString(),
  };
}
