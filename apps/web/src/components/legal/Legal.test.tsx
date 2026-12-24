import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { loadMessages } from '@menehune/i18n';
import { GEO_DATASET_VERSIONS } from '@menehune/shared';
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
const en = loadMessages('en');
const PENDING_SECTION = ja['pending.section'];

// 中身のある章（030 の天文、040 の暦と祝日、050 の星図、080 の地図と天気）。6 章とも埋まった
const FILLED_IDS: readonly AttributionSection['id'][] = ['almanac', 'astronomy', 'holidays', 'star-chart', 'map', 'weather'];

// 080 の地図の章（12.1, 11.2）。地理院タイル、国土数値情報（行政区域データ）、国の境界、時刻帯の境界
const MAP_ENTRIES = [
  {
    nameKey: 'attribution.map.gsi.name',
    providerKey: 'attribution.map.gsi.provider',
    license: '公共データ利用規約 第1.0版',
    url: 'https://maps.gsi.go.jp/development/ichiran.html',
  },
  {
    nameKey: 'attribution.map.n03.name',
    providerKey: 'attribution.map.n03.provider',
    license: 'CC BY 4.0',
    url: `https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-${GEO_DATASET_VERSIONS.n03.version}.html`,
  },
  {
    nameKey: 'attribution.map.natural-earth.name',
    providerKey: 'attribution.map.natural-earth.provider',
    license: 'Public domain',
    url: 'https://www.naturalearthdata.com/',
  },
  {
    nameKey: 'attribution.map.timezone.name',
    providerKey: 'attribution.map.timezone.provider',
    license: 'ODbL 1.0',
    url: 'https://github.com/evansiroky/timezone-boundary-builder',
  },
] as const;

// 080 の天気の章（12.2）
const WEATHER_ENTRIES = [
  {
    nameKey: 'attribution.weather.open-meteo.name',
    providerKey: 'attribution.weather.open-meteo.provider',
    license: 'CC BY 4.0',
    url: 'https://open-meteo.com/',
  },
] as const;

// 050 の星図の章（12.5, 12.6）。星表、星座線、恒星の英名、星座の和名、47 地点、位置の照合の資料
const STAR_CHART_ENTRIES = [
  {
    nameKey: 'attribution.star-chart.bsc.name',
    providerKey: 'attribution.star-chart.bsc.provider',
    license: 'Citation: Hoffleit & Warren (1991)',
    url: 'http://tdc-www.harvard.edu/catalogs/bsc5.html',
  },
  {
    nameKey: 'attribution.star-chart.d3-celestial.name',
    providerKey: 'attribution.star-chart.d3-celestial.provider',
    license: 'BSD-3-Clause, Copyright (c) 2015, Olaf Frohn',
    url: 'https://github.com/ofrohn/d3-celestial',
  },
  {
    nameKey: 'attribution.star-chart.iau-wgsn.name',
    providerKey: 'attribution.star-chart.iau-wgsn.provider',
    license: 'IAU',
    url: 'https://www.pas.rochester.edu/~emamajek/WGSN/',
  },
  {
    nameKey: 'attribution.star-chart.naoj-constellations.name',
    providerKey: 'attribution.star-chart.naoj-constellations.provider',
    license: '(C) 国立天文台',
    url: 'https://eco.mtk.nao.ac.jp/koyomi/faq/constellations.html',
  },
  {
    nameKey: 'attribution.star-chart.gsi.name',
    providerKey: 'attribution.star-chart.gsi.provider',
    license: '公共データ利用規約 第1.0版',
    url: 'https://maps.gsi.go.jp/',
  },
  {
    nameKey: 'attribution.star-chart.horizons.name',
    providerKey: 'attribution.star-chart.horizons.provider',
    license: 'NASA/JPL',
    url: 'https://ssd.jpl.nasa.gov/horizons/',
  },
] as const;

// 040 の暦の章（10.3）。暦要項と暦象年表は国立天文台 暦計算室の資料で、自由な利用と「(C) 国立天文台」の表示が条件
const ALMANAC_ENTRIES = [
  {
    nameKey: 'attribution.almanac.yoko.name',
    providerKey: 'attribution.almanac.yoko.provider',
    license: '(C) 国立天文台',
    url: 'https://eco.mtk.nao.ac.jp/koyomi/yoko/',
  },
  {
    nameKey: 'attribution.almanac.nenpyo.name',
    providerKey: 'attribution.almanac.nenpyo.provider',
    license: '(C) 国立天文台',
    url: 'https://eco.mtk.nao.ac.jp/koyomi/cande/',
  },
] as const;

// 040 の祝日の章（10.3）。内閣府の表は公共データ利用規約 第1.0版
const HOLIDAYS_ENTRIES = [
  {
    nameKey: 'attribution.holidays.cao.name',
    providerKey: 'attribution.holidays.cao.provider',
    license: '公共データ利用規約 第1.0版',
    url: 'https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html',
  },
] as const;

// 章の項目の dd の並び（名前、提供元、ライセンス、リンク）
function definitionsOf(
  messages: Record<string, string>,
  entries: readonly { nameKey: string; providerKey: string; license: string; url: string }[],
) {
  return entries.flatMap((e) => [messages[e.nameKey], messages[e.providerKey], e.license, e.url]);
}

function headingsOf(level: number) {
  return screen.getAllByRole('heading', { level }).map((h) => h.textContent);
}

describe('章立てのデータ (9.1, 9.2)', () => {
  it('出典表示はモック集と同じ 6 章で、どの章にも項目がある（080 で地図と天気を埋めた）', () => {
    expect(ATTRIBUTION_SECTIONS.map((s) => [s.id, s.headingKey])).toEqual([
      ['almanac', 'screen.attribution.almanac'],
      ['astronomy', 'screen.attribution.astronomy'],
      ['holidays', 'screen.attribution.holidays'],
      ['star-chart', 'screen.attribution.star-chart'],
      ['map', 'screen.attribution.map'],
      ['weather', 'screen.attribution.weather'],
    ]);
    expect(ATTRIBUTION_SECTIONS.every((s) => s.entries.length > 0)).toBe(true);
  });

  it('地図の章は 4 件と、取り込んでいる区域のデータの版と、加工と追加の出典の注記を持つ (080 の 12.1, 11.2)', () => {
    const map = ATTRIBUTION_SECTIONS.find((s) => s.id === 'map');
    expect(map?.entries).toEqual(MAP_ENTRIES);
    expect(map?.versionNote).toEqual({
      key: 'attribution.map.dataset-version',
      args: {
        n03Version: GEO_DATASET_VERSIONS.n03.version,
        n03BaseDate: GEO_DATASET_VERSIONS.n03.baseDate,
        naturalEarthVersion: GEO_DATASET_VERSIONS.naturalEarth.version,
      },
    });
    expect(map?.noteKey).toBe('attribution.map.note');
  });

  it('天気の章は Open-Meteo（CC BY 4.0）の 1 件と注記を持つ (080 の 12.2)', () => {
    const weather = ATTRIBUTION_SECTIONS.find((s) => s.id === 'weather');
    expect(weather?.entries).toEqual(WEATHER_ENTRIES);
    expect(weather?.versionNote).toBeUndefined();
    expect(weather?.noteKey).toBe('attribution.weather.note');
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

  it('暦の章は暦要項と暦象年表の 2 件と、日本時間の基準と 2033 年問題の注記を持つ (040 の 10.3)', () => {
    const almanac = ATTRIBUTION_SECTIONS.find((s) => s.id === 'almanac');
    expect(almanac?.entries).toEqual(ALMANAC_ENTRIES);
    expect(almanac?.noteKey).toBe('attribution.almanac.note');
  });

  it('祝日の章は内閣府の表の 1 件と、規則から求めて照らし合わせている注記を持つ (040 の 10.3)', () => {
    const holidays = ATTRIBUTION_SECTIONS.find((s) => s.id === 'holidays');
    expect(holidays?.entries).toEqual(HOLIDAYS_ENTRIES);
    expect(holidays?.noteKey).toBe('attribution.holidays.note');
  });

  it('星図の章は 6 件の出典と注記を持つ (050 の 12.5)', () => {
    const starChart = ATTRIBUTION_SECTIONS.find((s) => s.id === 'star-chart');
    expect(starChart?.entries).toEqual(STAR_CHART_ENTRIES);
    expect(starChart?.noteKey).toBe('attribution.star-chart.note');
  });

  it('プライバシーポリシーはモック集と同じ 7 章で、6 章に文面を結び付け、お問い合わせの章は文面がない (060 の 2.4, 2.5、080 の 12.3, 12.4)', () => {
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
      ['location', 'privacy.location.body'],
      ['sharing', 'privacy.sharing.body'],
      ['retention', 'privacy.retention.body'],
      ['cookies', 'privacy.cookies.body'],
      ['contact', null],
    ]);
  });
});

describe('出典表示のページ (9.1, 9.3, 9.4)', () => {
  it('題名と 6 章の見出しを出し、天文の章に 2 件と精度の注記を、中身のない章に準備中の表示を出す (030 の 9.5)', async () => {
    const { default: Page } = await import('../../app/attribution/page');
    renderWithI18n(<Page />);
    expect(headingsOf(1)).toEqual([ja['screen.attribution.title']]);
    expect(headingsOf(2)).toEqual(ATTRIBUTION_SECTIONS.map((s) => ja[s.headingKey]));
    expect(screen.getAllByRole('region')).toHaveLength(6);
    expect(screen.queryByText(PENDING_SECTION)).toBeNull();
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
    for (const section of ATTRIBUTION_SECTIONS.filter((s) => !FILLED_IDS.includes(s.id))) {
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

  it('暦の章に暦要項と暦象年表を、祝日の章に内閣府の表を出し、それぞれ章の末尾に注記を出す (040 の 10.3)', async () => {
    const { default: Page } = await import('../../app/attribution/page');
    renderWithI18n(<Page />);
    const almanac = screen.getByRole('region', { name: ja['screen.attribution.almanac'] });
    expect(within(almanac).getAllByRole('definition').map((d) => d.textContent)).toEqual(
      definitionsOf(ja, ALMANAC_ENTRIES),
    );
    expect(within(almanac).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(
      ALMANAC_ENTRIES.map((e) => e.url),
    );
    // 注記は日本時間の基準と 2033 年問題の 2 文
    expect(almanac.lastElementChild?.textContent).toBe(ja['attribution.almanac.note']);
    expect(ja['attribution.almanac.note']).toContain('日本時間');
    expect(ja['attribution.almanac.note']).toContain('2033');
    expect(within(almanac).queryByText(PENDING_SECTION)).toBeNull();

    const holidays = screen.getByRole('region', { name: ja['screen.attribution.holidays'] });
    expect(within(holidays).getAllByRole('definition').map((d) => d.textContent)).toEqual(
      definitionsOf(ja, HOLIDAYS_ENTRIES),
    );
    expect(holidays.lastElementChild?.textContent).toBe(ja['attribution.holidays.note']);
    expect(within(holidays).queryByText(PENDING_SECTION)).toBeNull();
  });

  it('星図の章に 6 件と注記を日英で出し、準備中の表示を出さない (050 の 12.5, 12.6)', async () => {
    const { default: Page } = await import('../../app/attribution/page');
    for (const [locale, messages] of [
      ['ja', ja],
      ['en', en],
    ] as const) {
      const view = renderWithI18n(<Page />, { locale });
      const section = screen.getByRole('region', { name: messages['screen.attribution.star-chart'] });
      expect(within(section).getAllByRole('definition').map((d) => d.textContent)).toEqual(definitionsOf(messages, STAR_CHART_ENTRIES));
      expect(within(section).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(STAR_CHART_ENTRIES.map((e) => e.url));
      expect(section.lastElementChild?.textContent).toBe(messages['attribution.star-chart.note']);
      expect(within(section).queryByText(messages['pending.section'])).toBeNull();
      view.unmount();
    }
    // CC BY-SA など継承の義務のあるライセンスのデータは挙げない (12.6)
    expect(STAR_CHART_ENTRIES.some((e) => /BY-SA/i.test(e.license))).toBe(false);
  });

  it('英語なら英語の辞書で出す (040 の 10.4)', async () => {
    const { default: Page } = await import('../../app/attribution/page');
    renderWithI18n(<Page />, { locale: 'en' });
    expect(headingsOf(1)).toEqual([en['screen.attribution.title']]);
    expect(screen.queryByText(en['pending.section'])).toBeNull();
    expect(screen.getByText(en['attribution.astronomy.accuracy'])).toBeTruthy();

    const almanac = screen.getByRole('region', { name: en['screen.attribution.almanac'] });
    expect(within(almanac).getAllByRole('definition').map((d) => d.textContent)).toEqual(
      definitionsOf(en, ALMANAC_ENTRIES),
    );
    expect(almanac.lastElementChild?.textContent).toBe(en['attribution.almanac.note']);
    expect(en['attribution.almanac.note']).toContain('Japan Standard Time');
    expect(en['attribution.almanac.note']).toContain('2033');

    const holidays = screen.getByRole('region', { name: en['screen.attribution.holidays'] });
    expect(within(holidays).getAllByRole('definition').map((d) => d.textContent)).toEqual(
      definitionsOf(en, HOLIDAYS_ENTRIES),
    );
    expect(holidays.lastElementChild?.textContent).toBe(en['attribution.holidays.note']);
  });

  it.each(['ja', 'en'] as const)(
    '%s：地図の章に 4 件、区域のデータの版、注記を、天気の章に Open-Meteo と注記を出す (080 の 12.1, 12.2, 11.2)',
    async (locale) => {
      const messages = loadMessages(locale);
      const { default: Page } = await import('../../app/attribution/page');
      renderWithI18n(<Page />, { locale });

      const map = screen.getByRole('region', { name: messages['screen.attribution.map'] });
      expect(within(map).getAllByRole('definition').map((d) => d.textContent)).toEqual(definitionsOf(messages, MAP_ENTRIES));
      expect(within(map).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(MAP_ENTRIES.map((e) => e.url));
      const paragraphs = [...map.querySelectorAll(':scope > p')].map((p) => p.textContent ?? '');
      expect(paragraphs).toHaveLength(2);
      // 版の行は辞書の雛形に GEO_DATASET_VERSIONS の値を入れたもの（11.2）
      const version = paragraphs[0] ?? '';
      expect(version).toContain(GEO_DATASET_VERSIONS.n03.version);
      expect(version).toContain(GEO_DATASET_VERSIONS.n03.baseDate);
      expect(version).toContain(`Natural Earth ${GEO_DATASET_VERSIONS.naturalEarth.version}`);
      expect(version).not.toMatch(/[{}]/);
      expect(map.lastElementChild?.textContent).toBe(messages['attribution.map.note']);
      expect(within(map).queryByText(messages['pending.section'])).toBeNull();

      const weather = screen.getByRole('region', { name: messages['screen.attribution.weather'] });
      expect(within(weather).getAllByRole('definition').map((d) => d.textContent)).toEqual(definitionsOf(messages, WEATHER_ENTRIES));
      expect(within(weather).getByRole('link').getAttribute('href')).toBe('https://open-meteo.com/');
      expect(weather.lastElementChild?.textContent).toBe(messages['attribution.weather.note']);
      expect(within(weather).queryByText(messages['pending.section'])).toBeNull();
    },
  );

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

// 060 の 2.4 で文面を出す 4 章と、080 の 12.3, 12.4 で文面を出す 2 章。お問い合わせの章だけ準備中
const PRIVACY_FILLED = ['collected', 'purpose', 'location', 'sharing', 'retention', 'cookies'] as const;
const PRIVACY_PENDING = ['contact'] as const;

describe('プライバシーポリシーのページ (9.2, 9.3, 9.4、060 の 2.4, 2.5)', () => {
  it.each(['ja', 'en'] as const)(
    '%s：題名と 7 章の見出しを出し、6 章に文面を、お問い合わせの章に準備中の表示を出す',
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
      expect(screen.getAllByText(messages['pending.section'])).toHaveLength(1);
    },
  );

  it('2.4 の文面は、保存する情報（識別子、表示名、設定）、目的、退会での消去、ログインの Cookie を述べる', () => {
    expect(ja['privacy.collected.body']).toMatch(/識別子.*表示名.*設定/);
    expect(ja['privacy.purpose.body']).toContain('表示名');
    expect(ja['privacy.retention.body']).toMatch(/退会.*消去/);
    expect(ja['privacy.cookies.body']).toContain('menehune.session_token');
  });

  it('12.3 の位置情報の扱い：位置を付けたときだけ集め、公開精度に丸めてほかの人に表示し、丸める前は本人にだけ表示する', () => {
    expect(ja['privacy.location.body']).toMatch(/投稿に位置を付けたときだけ取得/);
    expect(ja['privacy.location.body']).toMatch(/公開精度.*丸めてから、ほかの人に表示/);
    expect(ja['privacy.location.body']).toMatch(/丸める前の地点は投稿者本人にだけ表示/);
    expect(en['privacy.location.body']).toMatch(/only when a member attaches one to a post/);
    expect(en['privacy.location.body']).toMatch(/rounded to the precision the author chose .*before it is shown to others/);
    expect(en['privacy.location.body']).toMatch(/unrounded spot is shown only to the author/);
  });

  it('12.4 の第三者への提供：丸めた位置だけを天気の提供元に送り、表示する範囲の地図の画像を地図の提供元から読む', () => {
    expect(ja['privacy.sharing.body']).toMatch(/丸めた位置.*だけを天気の提供元.*に送ります/);
    expect(ja['privacy.sharing.body']).toContain('丸める前の地点は送りません');
    expect(ja['privacy.sharing.body']).toMatch(/表示する範囲の地図の画像を地図の提供元.*から読みます/);
    expect(en['privacy.sharing.body']).toMatch(/send only the rounded location .*to the weather provider/);
    expect(en['privacy.sharing.body']).toContain('The unrounded spot is never sent');
    expect(en['privacy.sharing.body']).toMatch(/map images for the area shown are loaded from the map provider/);
  });

  it('12.5 の保存の期間と削除：削除した投稿と退会した会員の投稿の位置と天気を、本文と同じ期間保存してから消去する', () => {
    expect(ja['privacy.retention.body']).toMatch(/退会で削除したもの.*本文と、投稿に付けた位置と天気を \d+ 日保存し、その後に消去/);
    expect(en['privacy.retention.body']).toMatch(/deleted with your account.*their text, and the location and weather attached to the posts, are kept for \d+ days.*erased/);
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
