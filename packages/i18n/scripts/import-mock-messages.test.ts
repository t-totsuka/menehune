// 2.1: the product dictionaries keep every mock key and its copy unchanged, drop the mock-only
// keys, and add the keys this spec needs in every language.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ADDED_MESSAGES, EXCLUDED_KEYS, MESSAGES_DIR, readMockMessages } from './import-mock-messages.ts';

const readJson = (locale: string): Record<string, string> =>
  JSON.parse(readFileSync(new URL(`${locale}.json`, MESSAGES_DIR), 'utf8')) as Record<string, string>;

const LANGS = ['ja', 'en'] as const;

// Keys that later specs add by hand to messages/*.json. Each spec appends its own keys here so
// that the exact-set check below still catches keys that slipped in by mistake.
const LATER_SPEC_KEYS: readonly string[] = [
  // 030-astronomy-events
  'astro.kind.planet-station',
  'astro.event.station-retrograde',
  'astro.event.station-prograde',
  'astro.riseset.basis-tokyo',
  'astro.accuracy.unverified',
  'event-list.period-invalid',
  'event-list.period-too-long',
  'error.astro-not-computable',
  'attribution.astronomy.engine.name',
  'attribution.astronomy.engine.provider',
  'attribution.astronomy.naoj.name',
  'attribution.astronomy.naoj.provider',
  'attribution.astronomy.accuracy',
  // 060-auth-users
  'auth.login.canceled',
  'auth.login.failed',
  'auth.logout.failed',
  'auth.display-name.invalid',
  'screen.login.not-received.email',
  'screen.settings.account',
  'screen.settings.save-failed',
  'toggle.lang.not-synced',
  'member.default-name',
  'account.withdraw.title',
  'account.withdraw.description',
  'account.withdraw.button',
  'account.withdraw.confirm-title',
  'account.withdraw.confirm-body',
  'account.withdraw.confirm',
  'account.withdraw.failed',
  'account.withdrawn',
  'privacy.collected.body',
  'privacy.purpose.body',
  'privacy.retention.body',
  'privacy.cookies.body',
  // 040-almanac-calendar（design.md「文言のキー（本 spec が足すもの、ja と en）」）
  'holiday.taiiku-no-hi',
  'holiday.kekkon-no-gi-1959',
  'holiday.taiso-no-rei',
  'holiday.sokuirei-seiden-no-gi',
  'holiday.kekkon-no-gi-1993',
  'holiday.sokui-no-hi',
  'almanac.note.unverified',
  'almanac.note.lunar-2033',
  'calendar.month-invalid',
  'calendar.events-unavailable',
  'calendar.legend.kou-start',
  'error.almanac-not-computable',
  'attribution.almanac.yoko.name',
  'attribution.almanac.yoko.provider',
  'attribution.almanac.nenpyo.name',
  'attribution.almanac.nenpyo.provider',
  'attribution.almanac.note',
  'attribution.holidays.cao.name',
  'attribution.holidays.cao.provider',
  'attribution.holidays.note',
  // 050-star-chart（design.md「文言のキー（本 spec が足すもの、ja と en）」）。星座は IAU の略号の小文字、
  // 恒星は契約の NAMED_STAR_HRS、地点は都道府県コード（i18n は star-catalog と Web を読めないので書き写す）
  ...'and ant aps aqr aql ara ari aur boo cae cam cnc cvn cma cmi cap car cas cen cep cet cha cir col com cra crb crv crt cru cyg del dor dra equ eri for gem gru her hor hya hyi ind lac leo lmi lep lib lup lyn lyr men mic mon mus nor oct oph ori pav peg per phe pic psc psa pup pyx ret sge sgr sco scl sct ser sex tau tel tri tra tuc uma umi vel vir vol vul'
    .split(' ')
    .map((id) => `constellation.${id}`),
  ...'424 2491 2326 5340 5459 5460 7001 1708 1713 2943 472 2061 5267 7557 4730 1457 6134 5056 2990 8728 7924 4853 3982'
    .split(' ')
    .map((hr) => `star.hr${hr}`),
  ...Array.from({ length: 47 }, (_, i) => `place.capital.${String(i + 1).padStart(2, '0')}`),
  'screen.star-chart.latitude',
  'screen.star-chart.longitude',
  'screen.star-chart.coordinates-hint',
  'screen.star-chart.preset',
  'screen.star-chart.preset-none',
  'screen.star-chart.current-location',
  'screen.star-chart.geolocation-failed',
  'screen.star-chart.limit',
  'screen.star-chart.limit.4',
  'screen.star-chart.limit.5',
  'screen.star-chart.limit.6-5',
  'screen.star-chart.submit',
  'screen.star-chart.url-invalid',
  'screen.star-chart.invalid-datetime',
  'screen.star-chart.invalid-latitude',
  'screen.star-chart.invalid-longitude',
  'sky.loading',
  'sky.accuracy-unverified',
  'sky.place.coordinates.ne',
  'sky.place.coordinates.nw',
  'sky.place.coordinates.se',
  'sky.place.coordinates.sw',
  'sky.place.named',
  'attribution.star-chart.bsc.name',
  'attribution.star-chart.bsc.provider',
  'attribution.star-chart.d3-celestial.name',
  'attribution.star-chart.d3-celestial.provider',
  'attribution.star-chart.iau-wgsn.name',
  'attribution.star-chart.iau-wgsn.provider',
  'attribution.star-chart.naoj-constellations.name',
  'attribution.star-chart.naoj-constellations.provider',
  'attribution.star-chart.gsi.name',
  'attribution.star-chart.gsi.provider',
  'attribution.star-chart.horizons.name',
  'attribution.star-chart.horizons.provider',
  'attribution.star-chart.note',
  // 070-posts-comments（design.md の「Boundary Commitments」の文言、「PostsCommentsRoute」と「画面の部品」）
  'post.target-date-range',
  'post.error.target-date',
  'post.error.body-empty',
  'post.error.body-too-long',
  'post.error.quota',
  'post.error.save-failed',
  'post.error.update-failed',
  'post.error.delete-failed',
  'post.error.list-fetch',
  'post.external-link',
  'post.delete.confirm-title',
  'post.delete.confirm-body',
  'post.delete.confirm',
  'post-card.author',
  'comment.error.body-empty',
  'comment.error.body-too-long',
  'comment.error.quota',
  'comment.error.unavailable',
  'comment.error.limit-reached',
  'comment.unavailable-hidden',
  'comment.error.save-failed',
  'comment.error.delete-failed',
  'comment.removed',
  'comment.reply-label',
  'comment.reply-open',
  'comment.delete.confirm-title',
  'comment.delete.confirm-body',
  'comment.delete.confirm',
  'notice.summary-comment',
  'notice.comment',
  'notice.empty',
  'notice.mark-all-read',
  'notice.mark-all-read-failed',
  'notice.receiving-off',
  'notice.receiving-off-link',
  'screen.top.section-pending',
  'screen.post-detail.page-title',
  'screen.post-detail.edited-at',
  'screen.post-detail.deleted',
  'screen.post-detail.edit',
  'screen.post-detail.delete',
  'screen.post-edit.create-title',
  'screen.post-edit.edit-title',
  // 080-post-location-weather（design.md「LocationField / PrecisionField」「LeafletMap」「PlaceAndSky」「画面の部品」
  // 「Error Handling」「PostsCommentsRoute（変更）」、12.1〜12.5）。折りたたみの見出しは location.summary と
  // location.label、節の説明は map.caption、出没は astro.riseset.*、天気の天候と単位は weather.* を使い回す
  'location.current',
  'location.current.locating',
  'location.center',
  'location.map.label',
  'location.point.unset',
  'location.point.checking',
  'location.point.placed',
  'location.abroad-note',
  'location.owner-note',
  'location.place.municipality',
  'location.star-chart-link',
  'location.error.point-required',
  'location.error.out-of-range',
  'location.error.far-from-land',
  'location.error.precision-invalid',
  'location.error.geolocation-failed',
  'error.unavailable',
  'map.describe.owner',
  'map.attribution-list',
  'map.unavailable',
  'map.zoom-in',
  'map.zoom-out',
  'weather.pending',
  'weather.credit',
  'attribution.map.gsi.name',
  'attribution.map.gsi.provider',
  'attribution.map.n03.name',
  'attribution.map.n03.provider',
  'attribution.map.natural-earth.name',
  'attribution.map.natural-earth.provider',
  'attribution.map.timezone.name',
  'attribution.map.timezone.provider',
  'attribution.map.dataset-version',
  'attribution.map.note',
  'attribution.weather.open-meteo.name',
  'attribution.weather.open-meteo.provider',
  'attribution.weather.note',
  'privacy.location.body',
  'privacy.sharing.body',
];
// モック集から移したが、後の spec が文言を直したキー（「モック集と同じ文言」の検査から除く）
const LATER_SPEC_CHANGED_KEYS: readonly string[] = [
  // 050-star-chart：地点は緯度経度で指定する。BSC5 はパブリックドメインと書かない (1.4, 12.5)
  'screen.star-chart.place-hint',
  'screen.attribution.star-chart.body',
  // 070-posts-comments：お知らせは、自分のコメントへの返信と、自分の投稿へのコメントの両方 (14.4, 10.17)
  'screen.settings.reply-notices',
  'screen.settings.reply-notices-hint',
  'screen.my-posts.notices-hint',
  // 080-post-location-weather：地図の説明は模式地図でなく本物の地図の文面にする (5.5)。約 1 km の円の中心は
  // 地点と一致させないので「地点を中心とした」と書かない (3.3, 2.1)
  'map.describe.exact',
  'map.describe.fuzzed-1km',
  'map.describe.municipality',
  'map.describe.prefecture',
  'map.describe.country',
  'location.precision.fuzzed-1km.description',
  // 080-post-location-weather：段階の名前は要件 2.1 と 060 の 8.3 の「正確な地点」（en は辞書の spot に合わせる）
  'location.precision.exact',
  // 080-post-location-weather：天気の値は気象モデルの推定値で観測所の観測ではないので「観測」でなく「時点」と書く (7.4)
  'weather.observed-at',
];
// モック集から移したが、後の spec が消したキー（どちらの検査でも、移したキーから除く）
const LATER_SPEC_REMOVED_KEYS: readonly string[] = [
  // 050-star-chart：「固定のサンプル」の注記は本物の星図では出さない (1.4)
  'screen.star-chart.fixed-sample',
  // 060-auth-users (6.11, design.md "LoginView"): the mockups' notes that login and saving are not real
  'screen.login.mock-note',
  'screen.settings.mock-note',
  // 070-posts-comments (1.12, 5.8): the mockups' notes that sending or posting saves nothing
  'screen.post-detail.comment-note',
  'screen.post-edit.mock-note',
];
const isKept = (key: string): boolean => !EXCLUDED_KEYS.includes(key) && !LATER_SPEC_REMOVED_KEYS.includes(key);
const product = { ja: readJson('ja'), en: readJson('en') };
const mock = { ja: readMockMessages('ja'), en: readMockMessages('en') };

describe('messages/*.json moved from the mockups', () => {
  it('has the same key set in ja and en', () => {
    expect(Object.keys(product.en).sort()).toEqual(Object.keys(product.ja).sort());
  });

  it('keeps the keys a later spec rewrote, with new copy (050, 070, 080)', () => {
    for (const lang of LANGS) {
      for (const key of LATER_SPEC_CHANGED_KEYS) {
        expect(mock[lang]).toHaveProperty([key]);
        expect(product[lang][key], `${lang} ${key}`).toBeTruthy();
        expect(product[lang][key], `${lang} ${key}`).not.toBe(mock[lang][key]);
      }
    }
  });

  it('drops the keys a later spec removed (050, 060, 070)', () => {
    for (const lang of LANGS) {
      for (const key of LATER_SPEC_REMOVED_KEYS) {
        expect(mock[lang]).toHaveProperty([key]);
        expect(product[lang]).not.toHaveProperty([key]);
      }
    }
  });

  it('drops the mock-only keys', () => {
    expect(EXCLUDED_KEYS).toEqual(['error.missing-sample', 'footer.note']);
    for (const lang of LANGS) {
      for (const key of [...EXCLUDED_KEYS, ...LATER_SPEC_REMOVED_KEYS]) expect(product[lang]).not.toHaveProperty([key]);
    }
  });

  it('adds the keys of this spec to every language', () => {
    const added = [
      'error.server',
      'error.rate-limited',
      'error.back-to-top',
      'pending.title',
      'pending.body',
      'pending.section',
      'toggle.lang.not-saved',
      'screen.attribution.field.name',
      'screen.attribution.field.provider',
      'screen.attribution.field.license',
      'screen.attribution.field.link',
    ];
    for (const lang of LANGS) {
      expect(Object.keys(ADDED_MESSAGES[lang]).sort()).toEqual([...added].sort());
      for (const key of added) expect(product[lang][key]).toBe(ADDED_MESSAGES[lang][key]);
    }
  });

  it('keeps every moved key with the same copy as the mockups', () => {
    for (const lang of LANGS) {
      const moved = Object.entries(mock[lang]).filter(([key]) => isKept(key) && !LATER_SPEC_CHANGED_KEYS.includes(key));
      expect(moved.length).toBeGreaterThan(600);
      for (const [key, copy] of moved) expect(product[lang][key], `${lang} ${key}`).toBe(copy);
    }
  });

  it('holds nothing but the moved, the added and the later-spec keys', () => {
    for (const lang of LANGS) {
      const expected = [
        ...Object.keys(mock[lang]).filter((key) => isKept(key)),
        ...Object.keys(ADDED_MESSAGES[lang]),
        ...LATER_SPEC_KEYS,
      ].sort();
      expect(Object.keys(product[lang]).sort()).toEqual(expected);
    }
  });
});
