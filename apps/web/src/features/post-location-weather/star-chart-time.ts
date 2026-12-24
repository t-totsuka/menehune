// 星図を開く日時（design.md「PlaceAndSky」の星図、star-chart-time）(8.2, 8.3)。
// その場所の日の入りの 1 時間後、日の入りがない日（極夜・白夜）や出没を読めなかったときは、
// 対象日のその場所の 21 時にする。星図の URL（050）は日本時間で受けるので、日本時間の YYYY-MM-DDTHH:mm にする

/** 日の入りに要る項目（API の日月の出没の応答の sun.set と同じ形。UTC の ISO 8601 か null） */
export interface SunsetSource {
  readonly sun: { readonly set: string | null };
}

const HOUR_MS = 60 * 60 * 1000;
const EVENING_HOUR = 21;
const JST = 'Asia/Tokyo';

/** 時刻帯での年月日時分 */
function partsIn(at: Date, timeZone: string): { year: number; month: number; day: number; hour: number; minute: number } {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  const values = Object.fromEntries(formatter.formatToParts(at).map((part) => [part.type, part.value]));
  return {
    year: Number(values['year']),
    month: Number(values['month']),
    day: Number(values['day']),
    hour: Number(values['hour']),
    minute: Number(values['minute']),
  };
}

/** その時刻帯の UTC からのずれ（ミリ秒）。at の時点の値 */
function offsetMs(at: Date, timeZone: string): number {
  const p = partsIn(at, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  return asUtc - Math.floor(at.getTime() / 60_000) * 60_000;
}

/** 時刻帯での壁時計の日時（対象日の hour 時ちょうど）を、UTC の時点にする。夏時間の境目では、ずれを 2 回合わせる */
function zonedToUtc(date: string, hour: number, timeZone: string): Date {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  const wall = Date.UTC(year, month - 1, day, hour);
  let guess = wall - offsetMs(new Date(wall), timeZone);
  guess = wall - offsetMs(new Date(guess), timeZone);
  return new Date(guess);
}

const pad = (value: number): string => String(value).padStart(2, '0');

/** 日本時間の YYYY-MM-DDTHH:mm */
function toJstMinute(at: Date): string {
  const p = partsIn(at, JST);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/**
 * 星図を開く日時（日本時間の YYYY-MM-DDTHH:mm）。
 * riseSet は公開位置の点で対象日（その場所の時刻帯）の出没。読めなかったときは null を渡す
 */
export function starChartTime(riseSet: SunsetSource | null, targetDate: string, timeZone: string): string {
  const sunset = riseSet?.sun.set ?? null;
  const at = sunset === null ? zonedToUtc(targetDate, EVENING_HOUR, timeZone) : new Date(Date.parse(sunset) + HOUR_MS);
  return toJstMinute(at);
}
