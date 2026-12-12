// 暦の契約（design.md「AlmanacContract」）。型と定数だけを置く正本で、Web からも
// `@menehune/almanac-core/contract` として読む。
// このファイルは何も import しない（astro-core も src/ のほかのファイルも）。Web の束に計算の
// ライブラリが入らないようにするためで、contract.test.ts の「has no imports」で守る。
// ID は辞書のキーの末尾と同じ（`rokuyo.{id}`、`sekki.{id}`、`kou.{id}`、`zassetsu.{id}`、`holiday.{id}`、
// `moon-phase.{id}`）。並びは辞書の並びと同じで、これも contract.test.ts で確かめる（祝日は 2.6 で）

export type RokuyoId = 'sensho' | 'tomobiki' | 'sakimake' | 'butsumetsu' | 'taian' | 'shakko';

/** 六曜。先勝から赤口の順 (2.1) */
export const ROKUYO_IDS: readonly RokuyoId[] = Object.freeze(['sensho', 'tomobiki', 'sakimake', 'butsumetsu', 'taian', 'shakko'] as const);

export type SekkiId =
  | 'risshun'
  | 'usui'
  | 'keichitsu'
  | 'shunbun'
  | 'seimei'
  | 'kokuu'
  | 'rikka'
  | 'shoman'
  | 'boshu'
  | 'geshi'
  | 'shousho'
  | 'taisho'
  | 'risshu'
  | 'shosho'
  | 'hakuro'
  | 'shubun'
  | 'kanro'
  | 'soko'
  | 'ritto'
  | 'shosetsu'
  | 'taisetsu'
  | 'toji'
  | 'shokan'
  | 'daikan';

/** 二十四節気。立春（黄経 315°）から 15° ごとに大寒（300°）までの順 (4.1) */
export const SEKKI_IDS: readonly SekkiId[] = Object.freeze([
  'risshun',
  'usui',
  'keichitsu',
  'shunbun',
  'seimei',
  'kokuu',
  'rikka',
  'shoman',
  'boshu',
  'geshi',
  'shousho',
  'taisho',
  'risshu',
  'shosho',
  'hakuro',
  'shubun',
  'kanro',
  'soko',
  'ritto',
  'shosetsu',
  'taisetsu',
  'toji',
  'shokan',
  'daikan',
] as const);

type Digit = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';
/** 七十二候。k01〜k72 の 72 個（k00 と k73〜k79 は含まない） */
export type KouId = Exclude<`k0${Digit}` | `k${'1' | '2' | '3' | '4' | '5' | '6'}${Digit}` | `k7${'0' | '1' | '2'}`, 'k00'>;

/** 七十二候。k01（黄経 315°、東風解凍）から 5° ごとの順 (4.2) */
export const KOU_IDS: readonly KouId[] = Object.freeze(Array.from({ length: 72 }, (_, i) => `k${String(i + 1).padStart(2, '0')}` as KouId));

export type ZassetsuId =
  | 'setsubun'
  | 'higan-spring'
  | 'higan-autumn'
  | 'shanichi-spring'
  | 'shanichi-autumn'
  | 'hachijuhachiya'
  | 'nyubai'
  | 'hangesho'
  | 'doyo-spring'
  | 'doyo-summer'
  | 'doyo-autumn'
  | 'doyo-winter'
  | 'nihyakutoka'
  | 'nihyakuhatsuka';

/** 雑節。辞書の順で、1 日に複数あるときの並び（AlmanacDay.zassetsu）の正本 (5.1–5.6) */
export const ZASSETSU_IDS: readonly ZassetsuId[] = Object.freeze([
  'setsubun',
  'higan-spring',
  'higan-autumn',
  'shanichi-spring',
  'shanichi-autumn',
  'hachijuhachiya',
  'nyubai',
  'hangesho',
  'doyo-spring',
  'doyo-summer',
  'doyo-autumn',
  'doyo-winter',
  'nihyakutoka',
  'nihyakuhatsuka',
] as const);

export type HolidayId =
  // 祝日法の祝日（辞書の既存の 16 個）
  | 'ganjitsu'
  | 'seijin-no-hi'
  | 'kenkoku-kinen-no-hi'
  | 'tenno-tanjobi'
  | 'shunbun-no-hi'
  | 'showa-no-hi'
  | 'kenpo-kinenbi'
  | 'midori-no-hi'
  | 'kodomo-no-hi'
  | 'umi-no-hi'
  | 'yama-no-hi'
  | 'keiro-no-hi'
  | 'shubun-no-hi'
  | 'sports-no-hi'
  | 'bunka-no-hi'
  | 'kinro-kansha-no-hi'
  // 体育の日（1966〜2019 年）
  | 'taiiku-no-hi'
  // 休日
  | 'furikae-kyujitsu'
  | 'kokumin-no-kyujitsu'
  // 一度きりの祝日
  | 'kekkon-no-gi-1959' // 皇太子明仁親王の結婚の儀
  | 'taiso-no-rei' // 昭和天皇の大喪の礼
  | 'sokuirei-seiden-no-gi' // 即位礼正殿の儀（1990 年と 2019 年）
  | 'kekkon-no-gi-1993' // 皇太子徳仁親王の結婚の儀
  | 'sokui-no-hi'; // 天皇の即位の日（2019 年）

/** 祝日と休日 (6.1) */
export const HOLIDAY_IDS: readonly HolidayId[] = Object.freeze([
  'ganjitsu',
  'seijin-no-hi',
  'kenkoku-kinen-no-hi',
  'tenno-tanjobi',
  'shunbun-no-hi',
  'showa-no-hi',
  'kenpo-kinenbi',
  'midori-no-hi',
  'kodomo-no-hi',
  'umi-no-hi',
  'yama-no-hi',
  'keiro-no-hi',
  'shubun-no-hi',
  'sports-no-hi',
  'bunka-no-hi',
  'kinro-kansha-no-hi',
  'taiiku-no-hi',
  'furikae-kyujitsu',
  'kokumin-no-kyujitsu',
  'kekkon-no-gi-1959',
  'taiso-no-rei',
  'sokuirei-seiden-no-gi',
  'kekkon-no-gi-1993',
  'sokui-no-hi',
] as const);

export type MoonPhaseId = 'new-moon' | 'first-quarter' | 'full-moon' | 'last-quarter';

/** 月の相。新月、上弦、満月、下弦の順 (3.2) */
export const MOON_PHASE_IDS: readonly MoonPhaseId[] = Object.freeze(['new-moon', 'first-quarter', 'full-moon', 'last-quarter'] as const);

/** 旧暦の日付 (1.6) */
export interface LunarDate {
  /** 1〜12 */
  readonly month: number;
  readonly leap: boolean;
  /** 1〜30 */
  readonly day: number;
  /** 旧暦 2033 年問題の期間の日（閏 11 月の案に合わせた値）(10.2) */
  readonly ambiguous: boolean;
}

/** 1 日の暦の情報（API の応答の 1 日分。祝日の「予定」の印は日付と今日で決まるので含めず、API が付ける） */
export interface AlmanacDay {
  /** YYYY-MM-DD（日本時間） */
  readonly date: string;
  /** 0 は日曜 */
  readonly weekday: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  readonly lunar: LunarDate;
  readonly rokuyo: RokuyoId;
  /** 正午月齢。小数第 1 位に丸めた値 */
  readonly moonAge: number;
  /** 相の瞬間を含む日だけ */
  readonly moonPhase: MoonPhaseId | null;
  /** 節気の日だけ */
  readonly sekki: SekkiId | null;
  /** その日の候、候の何日目か、候の始まりの日か */
  readonly kou: { readonly id: KouId; readonly day: number; readonly start: boolean };
  /** 0 個以上。ZASSETSU_IDS の順 */
  readonly zassetsu: readonly ZassetsuId[];
  readonly holiday: HolidayId | null;
}

/** 対象期間（日本時間の日付）(9.2) */
export const ALMANAC_RANGE: { readonly from: '1900-01-01'; readonly to: '2100-12-31' } = Object.freeze({ from: '1900-01-01', to: '2100-12-31' } as const);

/** 祝日法の施行日。これより前の日は祝日にしない (6.2) */
export const HOLIDAY_LAW_START = '1948-07-20';

/** 国立天文台の暦要項と照合した年の範囲（両端を含む）(10.1) */
export const ALMANAC_VERIFIED_YEAR_RANGE: { readonly from: 2004; readonly to: 2027 } = Object.freeze({ from: 2004, to: 2027 } as const);

/** 旧暦 2033 年問題の期間（両端を含む）(1.6, 10.2) */
export const LUNAR_2033_PERIOD: { readonly from: '2033-08-25'; readonly to: '2034-03-19' } = Object.freeze({ from: '2033-08-25', to: '2034-03-19' } as const);
