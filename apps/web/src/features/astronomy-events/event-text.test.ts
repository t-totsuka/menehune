import type { AstroEventKind, AstroEventType, BodyId } from '@menehune/astro-core/contract';
import { createTranslator, loadMessages } from '@menehune/i18n';
import { describe, expect, it } from 'vitest';
import { eventTitle, eventTone } from './event-text';

const ja = createTranslator(loadMessages('ja'));
const en = createTranslator(loadMessages('en'));

const title = (type: AstroEventType, bodies: readonly BodyId[]) => ({
  ja: eventTitle({ type, bodies }, ja),
  en: eventTitle({ type, bodies }, en),
});

describe('eventTitle (6.2, 6.9)', () => {
  it('月の現象（天体の名前を差し込まない）', () => {
    expect(title('new-moon', ['moon'])).toEqual({ ja: '新月', en: 'New Moon' });
    expect(title('first-quarter', ['moon'])).toEqual({ ja: '上弦の月', en: 'First Quarter Moon' });
    expect(title('full-moon', ['moon'])).toEqual({ ja: '満月', en: 'Full Moon' });
    expect(title('last-quarter', ['moon'])).toEqual({ ja: '下弦の月', en: 'Last Quarter Moon' });
    expect(title('perigee', ['moon'])).toEqual({ ja: '月が近地点を通過', en: 'Moon at Perigee' });
    expect(title('apogee', ['moon'])).toEqual({ ja: '月が遠地点を通過', en: 'Moon at Apogee' });
    expect(title('max-north', ['moon'])).toEqual({ ja: '月が最北', en: 'Moon at Northernmost Declination' });
    expect(title('max-south', ['moon'])).toEqual({ ja: '月が最南', en: 'Moon at Southernmost Declination' });
  });

  it('惑星 1 つの現象は {body} に天体の名前', () => {
    expect(title('opposition', ['jupiter'])).toEqual({ ja: '木星が衝', en: 'Jupiter at Opposition' });
    expect(title('superior-conjunction', ['mercury'])).toEqual({ ja: '水星が外合', en: 'Mercury at Superior Conjunction' });
    expect(title('inferior-conjunction', ['venus'])).toEqual({ ja: '金星が内合', en: 'Venus at Inferior Conjunction' });
    expect(title('greatest-elongation-east', ['mercury'])).toEqual({ ja: '水星が東方最大離角', en: 'Mercury at Greatest Eastern Elongation' });
    expect(title('greatest-elongation-west', ['venus'])).toEqual({ ja: '金星が西方最大離角', en: 'Venus at Greatest Western Elongation' });
    expect(title('station-retrograde', ['saturn'])).toEqual({ ja: '土星が留（逆行へ）', en: 'Saturn Stationary (Turning Retrograde)' });
    expect(title('station-prograde', ['neptune'])).toEqual({ ja: '海王星が留（順行へ）', en: 'Neptune Stationary (Turning Prograde)' });
  });

  it('天体 2 つの現象は {body1} {body2} に順の天体の名前', () => {
    expect(title('conjunction', ['sun', 'mars'])).toEqual({ ja: '太陽と火星が合', en: 'Conjunction of Sun and Mars' });
    expect(title('close-approach', ['moon', 'uranus'])).toEqual({ ja: '月と天王星が接近', en: 'Close Approach of Moon and Uranus' });
    expect(title('close-approach', ['venus', 'jupiter'])).toEqual({ ja: '金星と木星が接近', en: 'Close Approach of Venus and Jupiter' });
  });
});

describe('eventTone', () => {
  const tone = (kind: AstroEventKind, bodies: readonly BodyId[]) => eventTone({ kind, bodies });

  it('月の種類は moon', () => {
    expect(tone('moon-phase', ['moon'])).toBe('moon');
    expect(tone('moon-apsis', ['moon'])).toBe('moon');
    expect(tone('moon-declination', ['moon'])).toBe('moon');
  });

  it('天体に月を含む接近は moon、惑星どうしは planet', () => {
    expect(tone('close-approach', ['moon', 'mars'])).toBe('moon');
    expect(tone('close-approach', ['venus', 'jupiter'])).toBe('planet');
  });

  it('惑星現象は planet', () => {
    expect(tone('planet-conjunction', ['sun', 'jupiter'])).toBe('planet');
    expect(tone('planet-opposition', ['saturn'])).toBe('planet');
    expect(tone('planet-elongation', ['mercury'])).toBe('planet');
    expect(tone('planet-station', ['mars'])).toBe('planet');
  });
});
