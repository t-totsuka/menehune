// 星表の契約（design.md「StarCatalogPackage」）。型と定数だけを置く正本で、Web と前処理のスクリプトの
// 両方が読む。データ（data/*.json）の読み込みは index.ts が受け持つ。

/** J2000 の赤道座標の単位ベクトル [x, y, z]（x は春分点、z は天の北極） */
export type UnitVector = readonly [number, number, number];

export interface CatalogStar {
  /** BSC5 の HR 番号 */
  readonly hr: number;
  readonly vector: UnitVector;
  /** V 等級 */
  readonly vmag: number;
  /** 6.4：V 等級 < 1.5 か北極星。辞書のキーは `star.hr{hr}` */
  readonly named: boolean;
}

/** 星座の ID：IAU の略号の小文字（88 個。例 `ori`）。辞書のキーは `constellation.{id}` */
export type ConstellationId = string;

export interface CatalogConstellation {
  readonly id: ConstellationId;
  /** 線分の配列。各線分は 2 点 */
  readonly segments: readonly (readonly [UnitVector, UnitVector])[];
  /** 名前を置く位置（蛇座は 2 つ） */
  readonly labelAnchors: readonly UnitVector[];
}

export interface StarCatalog {
  /** vmag の昇順（同じ等級は HR の昇順）。限界等級は先頭からの切り出しで済む */
  readonly stars: readonly CatalogStar[];
  readonly constellations: readonly CatalogConstellation[];
}

/** 限界等級（6.2）。6.5 は星表のすべて */
export type MagnitudeLimit = 4 | 5 | 6.5;

/** 選べる限界等級（6.2） */
export const MAGNITUDE_LIMITS: readonly MagnitudeLimit[] = Object.freeze([4, 5, 6.5] as const);
/** 限界等級の初期値（6.2） */
export const DEFAULT_MAGNITUDE_LIMIT: MagnitudeLimit = 5;

/** 名前を付ける恒星の基準：V 等級がこれより小さい（明るい）恒星（6.4） */
export const NAMED_STAR_VMAG_BELOW = 1.5;
/** 北極星（こぐま座 α）の HR 番号。等級によらず名前を付ける（6.4） */
export const POLARIS_HR = 424;

/**
 * 6.4 の名前を付ける恒星の HR（23 個）。辞書のキー `star.hr{hr}` の正本。
 * 前処理のテストが、BSC5 の V < 1.5 の恒星と北極星に一致することを確かめる。
 * ケンタウルス座 α の A（5459）と B（5460）は別に数える
 */
export const NAMED_STAR_HRS: readonly number[] = Object.freeze([
  424, // 北極星
  2491, // シリウス
  2326, // カノープス
  5340, // アークトゥルス
  5459, // リギル・ケンタウルス
  5460, // トリマン
  7001, // ベガ
  1708, // カペラ
  1713, // リゲル
  2943, // プロキオン
  472, // アケルナル
  2061, // ベテルギウス
  5267, // ハダル
  7557, // アルタイル
  4730, // アクルックス
  1457, // アルデバラン
  6134, // アンタレス
  5056, // スピカ
  2990, // ポルックス
  8728, // フォーマルハウト
  7924, // デネブ
  4853, // ミモザ
  3982, // レグルス
]);
