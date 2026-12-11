import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { loadMessages } from '@menehune/i18n';
import { renderWithI18n } from '../../test/render';
import type { AttributionSection } from '../../content/attribution';
import type { PrivacySection } from '../../content/privacy';

// 出典表示とプライバシーポリシーは、ログイン状態を見ない (9.4)。見ようとしたら失敗させる
vi.mock('../../platform/viewer', () => ({
  getViewer: () => {
    throw new Error('legal pages must not read the viewer');
  },
}));

const { ATTRIBUTION_SECTIONS } = await import('../../content/attribution');
const { PRIVACY_SECTIONS } = await import('../../content/privacy');
const { AttributionView } = await import('./AttributionView');
const { PrivacyView } = await import('./PrivacyView');

const ja = loadMessages('ja');
const PENDING_SECTION = ja['pending.section'];

function headingsOf(level: number) {
  return screen.getAllByRole('heading', { level }).map((h) => h.textContent);
}

describe('章立てのデータ (9.1, 9.2)', () => {
  it('出典表示はモック集と同じ 6 章で、本 spec では項目が空', () => {
    expect(ATTRIBUTION_SECTIONS.map((s) => [s.id, s.headingKey])).toEqual([
      ['almanac', 'screen.attribution.almanac'],
      ['astronomy', 'screen.attribution.astronomy'],
      ['holidays', 'screen.attribution.holidays'],
      ['star-chart', 'screen.attribution.star-chart'],
      ['map', 'screen.attribution.map'],
      ['weather', 'screen.attribution.weather'],
    ]);
    expect(ATTRIBUTION_SECTIONS.every((s) => s.entries.length === 0)).toBe(true);
  });

  it('プライバシーポリシーはモック集と同じ 7 章で、本 spec では文面がない', () => {
    expect(PRIVACY_SECTIONS.map((s) => [s.id, s.headingKey])).toEqual([
      ['collected', 'screen.privacy.collected'],
      ['purpose', 'screen.privacy.purpose'],
      ['location', 'screen.privacy.location'],
      ['sharing', 'screen.privacy.sharing'],
      ['retention', 'screen.privacy.retention'],
      ['cookies', 'screen.privacy.cookies'],
      ['contact', 'screen.privacy.contact'],
    ]);
    expect(PRIVACY_SECTIONS.every((s) => s.bodyKey === null)).toBe(true);
  });
});

describe('出典表示のページ (9.1, 9.3, 9.4)', () => {
  it('題名と 6 章の見出しを出し、すべての章に準備中の表示を出す', async () => {
    const { default: Page } = await import('../../app/attribution/page');
    renderWithI18n(<Page />);
    expect(headingsOf(1)).toEqual([ja['screen.attribution.title']]);
    expect(headingsOf(2)).toEqual(ATTRIBUTION_SECTIONS.map((s) => ja[s.headingKey]));
    for (const region of screen.getAllByRole('region')) {
      expect(within(region).getByText(PENDING_SECTION)).toBeTruthy();
    }
    expect(screen.getAllByRole('region')).toHaveLength(6);
  });

  it('項目が 1 つある章は、名前、提供元、ライセンス、リンクを出し、準備中の表示を出さない', () => {
    const sections: AttributionSection[] = [
      {
        id: 'weather',
        headingKey: 'screen.attribution.weather',
        entries: [
          {
            nameKey: 'screen.attribution.weather',
            providerKey: 'screen.attribution.map',
            license: 'CC BY 4.0',
            url: 'https://example.com/source',
          },
        ],
      },
      { id: 'map', headingKey: 'screen.attribution.map', entries: [] },
    ];
    renderWithI18n(<AttributionView sections={sections} />);
    const weather = screen.getByRole('region', { name: ja['screen.attribution.weather'] });
    const terms = within(weather).getAllByRole('term').map((t) => t.textContent);
    const defs = within(weather).getAllByRole('definition').map((d) => d.textContent);
    expect(terms).toEqual([
      ja['screen.attribution.field.name'],
      ja['screen.attribution.field.provider'],
      ja['screen.attribution.field.license'],
      ja['screen.attribution.field.link'],
    ]);
    expect(defs).toEqual([
      ja['screen.attribution.weather'],
      ja['screen.attribution.map'],
      'CC BY 4.0',
      'https://example.com/source',
    ]);
    expect(within(weather).getByRole('link').getAttribute('href')).toBe('https://example.com/source');
    expect(within(weather).queryByText(PENDING_SECTION)).toBeNull();
    const map = screen.getByRole('region', { name: ja['screen.attribution.map'] });
    expect(within(map).getByText(PENDING_SECTION)).toBeTruthy();
  });

  it('英語なら英語の辞書で出す', async () => {
    const en = loadMessages('en');
    const { default: Page } = await import('../../app/attribution/page');
    renderWithI18n(<Page />, { locale: 'en' });
    expect(headingsOf(1)).toEqual([en['screen.attribution.title']]);
    expect(screen.getAllByText(en['pending.section'])).toHaveLength(6);
  });
});

describe('プライバシーポリシーのページ (9.2, 9.3, 9.4)', () => {
  it('題名と 7 章の見出しを出し、すべての章に準備中の表示を出す', async () => {
    const { default: Page } = await import('../../app/privacy/page');
    renderWithI18n(<Page />);
    expect(headingsOf(1)).toEqual([ja['screen.privacy.title']]);
    expect(headingsOf(2)).toEqual(PRIVACY_SECTIONS.map((s) => ja[s.headingKey]));
    const regions = screen.getAllByRole('region');
    expect(regions).toHaveLength(7);
    for (const region of regions) {
      expect(within(region).getByText(PENDING_SECTION)).toBeTruthy();
    }
  });

  it('文面のある章は文面を出し、準備中の表示を出さない', () => {
    const sections: PrivacySection[] = [
      { id: 'cookies', headingKey: 'screen.privacy.cookies', bodyKey: 'screen.privacy.cookies.body' },
    ];
    renderWithI18n(<PrivacyView sections={sections} />);
    const region = screen.getByRole('region', { name: ja['screen.privacy.cookies'] });
    expect(within(region).getByText(ja['screen.privacy.cookies.body'])).toBeTruthy();
    expect(within(region).queryByText(PENDING_SECTION)).toBeNull();
  });
});
