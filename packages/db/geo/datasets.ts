// 取り込む区域のデータの版、URL、SHA-256（design.md「GeoDatasets / GeoFetch / GeoBuild / GeoFixture」の GeoDatasets。
// 3.12、11.1、11.2）。版は出典表示も読むので @menehune/shared の GEO_DATASET_VERSIONS に置き、ここはそれを使う。
// - pnpm db:geo:fetch が URL から取得し、SHA-256 を確かめて .geo-cache/ に置く
// - docker/geo-import.sh が .geo-cache/ のファイルを geo_staging に入れ、版を geo_staging.versions に書く
// - pnpm db:geo:build が staging の版と GEO_DATASET_VERSIONS を比べ、違えば止まる
//
// 版を上げるときは、shared の GEO_DATASET_VERSIONS と、ここの URL、ファイル名、SHA-256 を一緒に変える
// （手順は docs/development.md「区域のデータ」）
import { GEO_DATASET_VERSIONS } from '@menehune/shared';

export interface GeoDataset {
  /** geo_datasets と geo_staging.versions の name */
  name: 'n03' | 'naturalEarth';
  /** 版（GEO_DATASET_VERSIONS の値） */
  version: string;
  url: string;
  /** 取得したファイルの SHA-256（16 進の小文字） */
  sha256: string;
  /** .geo-cache/ に置くファイル名 */
  file: string;
  /** ogr2ogr が読むパス（.geo-cache/ からの相対。ZIP の中は GDAL の /vsizip/ で読む） */
  source: string;
}

/** 国土数値情報（行政区域データ）N03-2026。全国の ZIP（約 803 MB、GeoJSON は展開後 約 580 MB） */
const N03_FILE = 'N03-20260101_GML.zip';

/** Natural Earth 1:10m admin-0 countries の日本の視点の版（GeoJSON 約 13 MB）。タグで版を固定した GitHub の原本 */
const NATURAL_EARTH_FILE = 'ne_10m_admin_0_countries_jpn.geojson';

export const GEO_DATASETS = {
  n03: {
    name: 'n03',
    version: GEO_DATASET_VERSIONS.n03.version,
    url: `https://nlftp.mlit.go.jp/ksj/gml/data/N03/${GEO_DATASET_VERSIONS.n03.version}/${N03_FILE}`,
    sha256: '1f714fca019e22e6f84012dba420384fc7b49c6ad8bd0a867ab1cfb593a78477',
    file: N03_FILE,
    source: `/vsizip/${N03_FILE}/N03-20260101.geojson`,
  },
  naturalEarth: {
    name: 'naturalEarth',
    version: GEO_DATASET_VERSIONS.naturalEarth.version,
    url: `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v${GEO_DATASET_VERSIONS.naturalEarth.version}/geojson/${NATURAL_EARTH_FILE}`,
    sha256: '11bc047064a5cf2db03efc2aece341e657df2dd59ad715a8221cc1575697df1b',
    file: NATURAL_EARTH_FILE,
    source: NATURAL_EARTH_FILE,
  },
} as const satisfies Record<string, GeoDataset>;

/** 政令指定都市（20 市）。N03 は区ごとの地物で、区のコードから市のコードを機械的に出せないので表で持つ */
export interface DesignatedCity {
  /** 市のコード（5 桁） */
  code: string;
  /** 都道府県のコード（2 桁） */
  prefectureCode: string;
  /** 市の名前（N03_004 と同じ） */
  name: string;
}

export const DESIGNATED_CITIES: readonly DesignatedCity[] = [
  { code: '01100', prefectureCode: '01', name: '札幌市' },
  { code: '04100', prefectureCode: '04', name: '仙台市' },
  { code: '11100', prefectureCode: '11', name: 'さいたま市' },
  { code: '12100', prefectureCode: '12', name: '千葉市' },
  { code: '14100', prefectureCode: '14', name: '横浜市' },
  { code: '14130', prefectureCode: '14', name: '川崎市' },
  { code: '14150', prefectureCode: '14', name: '相模原市' },
  { code: '15100', prefectureCode: '15', name: '新潟市' },
  { code: '22100', prefectureCode: '22', name: '静岡市' },
  { code: '22130', prefectureCode: '22', name: '浜松市' },
  { code: '23100', prefectureCode: '23', name: '名古屋市' },
  { code: '26100', prefectureCode: '26', name: '京都市' },
  { code: '27100', prefectureCode: '27', name: '大阪市' },
  { code: '27140', prefectureCode: '27', name: '堺市' },
  { code: '28100', prefectureCode: '28', name: '神戸市' },
  { code: '33100', prefectureCode: '33', name: '岡山市' },
  { code: '34100', prefectureCode: '34', name: '広島市' },
  { code: '40100', prefectureCode: '40', name: '北九州市' },
  { code: '40130', prefectureCode: '40', name: '福岡市' },
  { code: '43100', prefectureCode: '43', name: '熊本市' },
];
