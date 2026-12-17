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
  it('出典表示はモック集と同じ 6 章で、天文の章のほかは項目が空', () => {
    expect(ATTRIBUTION_SECTIONS.map((s) => [s.id, s.headingKey])).toEqual([
      ['almanac', 'screen.attribution.almanac'],
      ['astronomy', 'screen.attribution.astronomy'],
      ['holidays', 'screen.attribution.holidays'],
      ['star-chart', 'screen.attribution.star-chart'],
      ['map', 'screen.attribution.map'],
      ['weather', 'screen.attribution.weather'],
    ]);
    const others = ATTRIBUTION_SECTIONS.filter((s) => s.id !== 'astronomy');
    expect(others.every((s) => s.entries.length === 0 && s.noteKey === undefined)).toBe(true);
  });

  it('天文の章は astronomy-engine と国立天文台 暦計算室の 2 件と、時刻の精度の注記を持つ (030 の 9.5)', () => {
    const astronomy = ATTRIBUTION_SECTIONS.find((s) => s.id === 'astronomy');
    expect(astronomy?.entries).toEqual([
      {
        nameKey: 'attribution.astronomy.engine.name',
        providerKey: 'attribution.astronomy.engine.provider',
        license: 'MIT',
        url: 'https://github.com/cosinekitty/astronomy',
      },
      {
        nameKey: 'attribution.astronomy.naoj.name',
        providerKey: 'attribution.astronomy.naoj.provider',
        license: '(C) 国立天文台',
        url: 'https://eco.mtk.nao.ac.jp/koyomi/',
      },
    ]);
    expect(astronomy?.noteKey).toBe('attribution.astronomy.accuracy');
  });

  it('プライバシーポリシーはモック集と同じ 7 章で、4 章に会員の文面を結び付け、3 章は文面がない (060 の 2.4, 2.5)', () => {
    expect(PRIVACY_SECTIONS.map((s) => [s.id, s.headingKey])).toEqual([
      ['collected', 'screen.privacy.collected'],
      ['purpose', 'screen.privacy.purpose'],
      ['location', 'screen.privacy.location'],
      ['sharing', 'screen.privacy.sharing'],
      ['retention', 'screen.privacy.retention'],
      ['cookies', 'screen.privacy.cookies'],
      ['contact', 'screen.privacy.contact'],
    ]);
    expect(PRIVACY_SECTIONS.map((s) => [s.id, s.bodyKey])).toEqual([
      ['collected', 'privacy.collected.body'],
      ['purpose', 'privacy.purpose.body'],
      ['location', null],
      ['sharing', null],
      ['retention', 'privacy.retention.body'],
      ['cookies', 'privacy.cookies.body'],
      ['contact', null],
    ]);
  });
});

describe('出典表示のページ (9.1, 9.3, 9.4)', () => {
  it('題名と 6 章の見出しを出し、天文の章に 2 件と精度の注記を、ほかの章に準備中の表示を出す (030 の 9.5)', async () => {
    const { default: Page } = await import('../../app/attribution/page');
    renderWithI18n(<Page />);
    expect(headingsOf(1)).toEqual([ja['screen.attribution.title']]);
    expect(headingsOf(2)).toEqual(ATTRIBUTION_SECTIONS.map((s) => ja[s.headingKey]));
    expect(screen.getAllByRole('region')).toHaveLength(6);
    const astronomy = screen.getByRole('region', { name: ja['screen.attribution.astronomy'] });
    const defs = within(astronomy).getAllByRole('definition').map((d) => d.textContent);
    expect(defs).toEqual([
      ja['attribution.astronomy.engine.name'],
      ja['attribution.astronomy.engine.provider'],
      'MIT',
      'https://github.com/cosinekitty/astronomy',
      ja['attribution.astronomy.naoj.name'],
      ja['attribution.astronomy.naoj.provider'],
      '(C) 国立天文台',
      'https://eco.mtk.nao.ac.jp/koyomi/',
    ]);
    expect(within(astronomy).getByText(ja['attribution.astronomy.accuracy'])).toBeTruthy();
    expect(within(astronomy).queryByText(PENDING_SECTION)).toBeNull();
    for (const section of ATTRIBUTION_SECTIONS.filter((s) => s.id !== 'astronomy')) {
      const region = screen.getByRole('region', { name: ja[section.headingKey] });
      expect(within(region).getByText(PENDING_SECTION)).toBeTruthy();
    }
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
    expect(screen.getAllByText(en['pending.section'])).toHaveLength(5);
    expect(screen.getByText(en['attribution.astronomy.accuracy'])).toBeTruthy();
  });

  it('注記のある章は章の末尾に注記を出し、注記のない章は出さない (030 の 9.5)', () => {
    const entry = {
      nameKey: 'attribution.astronomy.engine.name',
      providerKey: 'attribution.astronomy.engine.provider',
      license: 'MIT',
      url: 'https://example.com/engine',
    } as const;
    const sections: AttributionSection[] = [
      {
        id: 'astronomy',
        headingKey: 'screen.attribution.astronomy',
        entries: [entry],
        noteKey: 'attribution.astronomy.accuracy',
      },
      { id: 'weather', headingKey: 'screen.attribution.weather', entries: [entry] },
    ];
    renderWithI18n(<AttributionView sections={sections} />);
    const note = ja['attribution.astronomy.accuracy'];
    const astronomy = screen.getByRole('region', { name: ja['screen.attribution.astronomy'] });
    expect(astronomy.lastElementChild?.textContent).toBe(note);
    const weather = screen.getByRole('region', { name: ja['screen.attribution.weather'] });
    expect(within(weather).queryByText(note)).toBeNull();
    expect(weather.lastElementChild?.tagName).toBe('DL');
  });
});

// 060 の 2.4 で文面を出す 4 章と、2.5 で準備中のままの 3 章
const PRIVACY_FILLED = ['collected', 'purpose', 'retention', 'cookies'] as const;
const PRIVACY_PENDING = ['location', 'sharing', 'contact'] as const;

describe('プライバシーポリシーのページ (9.2, 9.3, 9.4、060 の 2.4, 2.5)', () => {
  it.each(['ja', 'en'] as const)(
    '%s：題名と 7 章の見出しを出し、4 章に会員の文面を、3 章に準備中の表示を出す',
    async (locale) => {
      const messages = loadMessages(locale);
      const { default: Page } = await import('../../app/privacy/page');
      renderWithI18n(<Page />, { locale });
      expect(headingsOf(1)).toEqual([messages['screen.privacy.title']]);
      expect(headingsOf(2)).toEqual(PRIVACY_SECTIONS.map((s) => messages[s.headingKey]));
      expect(screen.getAllByRole('region')).toHaveLength(7);
      for (const id of PRIVACY_FILLED) {
        const region = screen.getByRole('region', { name: messages[`screen.privacy.${id}`] });
        expect(within(region).getByText(messages[`privacy.${id}.body`])).toBeTruthy();
        expect(within(region).queryByText(messages['pending.section'])).toBeNull();
      }
      for (const id of PRIVACY_PENDING) {
        const region = screen.getByRole('region', { name: messages[`screen.privacy.${id}`] });
        expect(within(region).getByText(messages['pending.section'])).toBeTruthy();
      }
      expect(screen.getAllByText(messages['pending.section'])).toHaveLength(3);
    },
  );

  it('2.4 の文面は、保存する情報（識別子、表示名、設定）、目的、退会での消去、ログインの Cookie を述べる', () => {
    expect(ja['privacy.collected.body']).toMatch(/識別子.*表示名.*設定/);
    expect(ja['privacy.purpose.body']).toContain('表示名');
    expect(ja['privacy.retention.body']).toMatch(/退会.*消去/);
    expect(ja['privacy.cookies.body']).toContain('menehune.session_token');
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
