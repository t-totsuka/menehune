import { describe, expect, it } from 'vitest';
import { starChartTime } from './star-chart-time';

const withSunset = (set: string | null) => ({ sun: { set } });

describe('starChartTime (8.2, 8.3)', () => {
  it('日の入りの 1 時間後を、日本時間の YYYY-MM-DDTHH:mm にする', () => {
    // 日の入り 17:30（日本時間）→ 18:30
    expect(starChartTime(withSunset('2026-12-24T08:30:00Z'), '2026-12-24', 'Asia/Tokyo')).toBe('2026-12-24T18:30');
  });

  it('日の入りがない日（極夜・白夜）は、対象日のその場所の 21 時にする', () => {
    expect(starChartTime(withSunset(null), '2026-06-21', 'Asia/Tokyo')).toBe('2026-06-21T21:00');
  });

  it('出没を読めなかったときも、対象日のその場所の 21 時にする', () => {
    expect(starChartTime(null, '2026-12-24', 'Asia/Tokyo')).toBe('2026-12-24T21:00');
  });

  it('国外の日の入りは、その場所の時刻で 1 時間後を日本時間に直す（日付が変わる）', () => {
    // パリの日の入り 16:55（CET）→ 17:55 パリ = 16:55Z = 翌 01:55 日本時間
    expect(starChartTime(withSunset('2026-12-24T15:55:00Z'), '2026-12-24', 'Europe/Paris')).toBe('2026-12-25T01:55');
  });

  it('国外で日の入りがない日は、その場所の 21 時を日本時間に直す（夏時間を含む）', () => {
    // ロングイェールビーンの白夜。21:00 CEST（UTC+2）= 19:00Z = 翌 04:00 日本時間
    expect(starChartTime(withSunset(null), '2026-06-21', 'Arctic/Longyearbyen')).toBe('2026-06-22T04:00');
    // ロサンゼルス 21:00 PST（UTC-8）= 翌 05:00Z = 翌 14:00 日本時間
    expect(starChartTime(null, '2026-12-24', 'America/Los_Angeles')).toBe('2026-12-25T14:00');
    // UTC より進んだ時刻帯で日付が戻る：オークランド 21:00 NZDT（UTC+13）= 08:00Z = 17:00 日本時間
    expect(starChartTime(null, '2026-12-24', 'Pacific/Auckland')).toBe('2026-12-24T17:00');
  });
});
