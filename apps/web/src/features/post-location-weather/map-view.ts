// Leaflet の地図を組み立てる処理（design.md「LeafletMap」）(1.6, 1.7, 4.5, 4.6, 5.4, 5.6)。
// LeafletMap（React の部品）から、読み込んだ Leaflet と地図の入れ物を受けて呼ぶ。React には依存しない。
// - 縮尺：点は z16、円は z14、区域と国は形の範囲に合わせる。国外では最大を maxZoomAbroad にする (5.4)
// - 本人（owner）は公開の形に加えて地点の印を出し、公開（public）は地点の印を出さない (4.5, 4.6)
// - 入力（picker）は、クリックで地点を置き、中心の地点を返せる (1.6, 1.7)。地点の確かめで国外とわかったら
//   setDomestic(false) で最大の縮尺を国外の上限に替える（地図は作り直さない）
// - 地図の状態（読み込み中、描けた、出せない）を onStatus で知らせる。出せないときは部品が説明文を文字で出す (5.6)。
//   区域の形を読めないときは出せない（あとから地図の画像が読めても戻さない）。
//   地図の画像は、読み込みの 1 回分（Leaflet の loading から load まで。load は失敗も含めて全部の画像が済んでから
//   起きる）で 1 枚も読めなかったときだけ出せないとする。画像は並んで読まれ、応答の順に tileerror と tileload が
//   起きるので、1 枚ごとの失敗では決めない（地理院タイルは国外の細かい縮尺の画像がなく、一部が 404 になる）。
//   出せないとしたあとに画像が読めたら（地図を動かした、通信が戻った）、どの使い方でも地図に戻す
// 色は Leaflet の既定の値ではなく、className で部品の CSS（トークン）から付ける
import type { LatLon } from '@menehune/shared';
import type { LatLngExpression, Map as LeafletMapInstance, Marker, Path } from 'leaflet';
import type { GeoJsonMultiPolygon } from './area-shape';
import type { LeafletModule } from './leaflet-setup';
import type { MapConfig } from './map-config';
import type { MapSubject } from './map-subject';

/** 点（「正確な地点」と、入力で置いた地点）の縮尺。街路が見える (5.4) */
export const POINT_ZOOM = 16;
/** 「約 1 km」の円の縮尺 */
export const CIRCLE_ZOOM = 14;
/** 入力で地点がまだないとき、区域の形を読む前の初めの表示（日本の全体） */
const JAPAN_VIEW = { center: { latitude: 36.2, longitude: 138.25 }, zoom: 5 } as const;
/** 国外の区域の形を読む前の初めの表示（世界の全体） */
const WORLD_VIEW = { center: { latitude: 20, longitude: 0 }, zoom: 2 } as const;
/** 区域の塗りの形（SVG の path）に付ける目印の属性（値は area）。E2E が形を見分ける */
export const AREA_SHAPE_ATTRIBUTE = 'data-map-shape';
/** 入力の地点の小数の桁数（位置の入力は小数 6 桁まで） */
const PICK_DECIMALS = 6;

export type MapView =
  | { readonly mode: 'public'; readonly subject: MapSubject; readonly domestic: boolean }
  | { readonly mode: 'owner'; readonly subject: MapSubject; readonly exact: LatLon; readonly domestic: boolean }
  /** domestic：地点が国内か（地点の確かめの結果）。省くと国内 */
  | { readonly mode: 'picker'; readonly point: LatLon | null; readonly domestic?: boolean };

export interface MapViewOptions {
  readonly view: MapView;
  readonly config: MapConfig;
  /** 円と区域の塗りに付けるクラス（部品の CSS） */
  readonly classNames: { readonly circle: string; readonly area: string };
  readonly fetchShape: (url: string, signal: AbortSignal) => Promise<GeoJsonMultiPolygon | null>;
  /** 拡大と縮小のボタンの名前（辞書の文言。Leaflet の英語の既定は使わない） */
  readonly zoomLabels: { readonly zoomIn: string; readonly zoomOut: string };
  /** 地図の状態が変わった（作った直後にも 1 度呼ぶ） */
  readonly onStatus: (status: MapStatus) => void;
  /** 入力で地点を置いた（クリック） */
  readonly onPick?: (point: LatLon) => void;
}

/** loading：区域の形を読んでいる。ready：描けた。unavailable：区域の形か、地図の画像を 1 枚も読めなかった */
export type MapStatus = 'loading' | 'ready' | 'unavailable';

export interface MapController {
  /** 地図の中心（入力の「地図の中心を地点にする」）。小数 6 桁、経度は ±180 に収める */
  center(): LatLon;
  /** 入力の地点を替える。地図で置いた地点でなければ（現在地など）その地点へ地図を動かす */
  setPickerPoint(point: LatLon | null): void;
  /** 入力の地点が国内か国外かを替え、最大の縮尺（地図と地図の画像の層）を合わせる (5.4)。作り直さない */
  setDomestic(domestic: boolean): void;
  destroy(): void;
}

const toLatLng = (point: LatLon): [number, number] => [point.latitude, point.longitude];
const round = (value: number): number => Number(value.toFixed(PICK_DECIMALS));
const samePoint = (a: LatLon | null, b: LatLon | null): boolean =>
  a !== null && b !== null && a.latitude === b.latitude && a.longitude === b.longitude;

function pickedPoint(latlng: { readonly lat: number; readonly lng: number; wrap(): { lat: number; lng: number } }): LatLon {
  const wrapped = latlng.wrap();
  return { latitude: round(wrapped.lat), longitude: round(wrapped.lng) };
}

export function createMapView(L: LeafletModule, container: HTMLElement, options: MapViewOptions): MapController {
  const { view, config } = options;
  const picker = view.mode === 'picker';
  const maxZoomOf = (inside: boolean) => (inside ? config.maxZoom : config.maxZoomAbroad);
  const domestic = view.mode === 'picker' ? view.domestic !== false : view.domestic;
  let maxZoom = maxZoomOf(domestic);
  const zoomFor = (zoom: number) => Math.min(zoom, maxZoom);
  const aborter = new AbortController();
  // 区域の形の状態（区域でなければ初めから ready）と、直近の読み込みの 1 回分で画像を 1 枚も読めなかったか
  let shape: 'pending' | 'ready' | 'failed' = view.mode !== 'picker' && view.subject.kind === 'area' ? 'pending' : 'ready';
  let tilesFailed = false;
  let reported: MapStatus | null = null;
  const report = () => {
    const status: MapStatus = shape === 'failed' || tilesFailed ? 'unavailable' : shape === 'ready' ? 'ready' : 'loading';
    if (status === reported || aborter.signal.aborted) return;
    reported = status;
    options.onStatus(status);
  };

  // 出典は部品が右下に自分で出す（Leaflet の出典の欄と接頭辞は使わない。5.7）。
  // 表示の地図はキーボードの操作とホイールでの拡大を持たない（説明文で伝え、ページのスクロールを奪わない）。
  // 入力の地図は Leaflet の既定のキーボード操作で動かす (1.7)
  const map: LeafletMapInstance = L.map(container, { attributionControl: false, zoomControl: false, keyboard: picker, scrollWheelZoom: picker, maxZoom });
  L.control.zoom({ zoomInTitle: options.zoomLabels.zoomIn, zoomOutTitle: options.zoomLabels.zoomOut }).addTo(map);
  let tilesLoaded = 0;
  const tiles = L.tileLayer(config.tileUrl, { maxZoom });
  tiles
    .on('loading', () => {
      tilesLoaded = 0;
    })
    .on('tileload', () => {
      tilesLoaded += 1;
      if (tilesFailed) {
        tilesFailed = false;
        report();
      }
    })
    .on('load', () => {
      if (tilesLoaded > 0) return;
      tilesFailed = true;
      report();
    })
    .addTo(map);
  const marker = (point: LatLon): Marker => L.marker(toLatLng(point), { keyboard: false, interactive: false, alt: '' }).addTo(map);
  const setView = (center: LatLngExpression, zoom: number) => map.setView(center, zoomFor(zoom));

  let pickerMarker: Marker | null = null;
  let lastPicked: LatLon | null = null;

  if (view.mode === 'picker') {
    if (view.point === null) {
      setView(toLatLng(JAPAN_VIEW.center), JAPAN_VIEW.zoom);
    } else {
      setView(toLatLng(view.point), POINT_ZOOM);
      pickerMarker = marker(view.point);
      lastPicked = view.point;
    }
    map.on('click', (event) => {
      const point = pickedPoint(event.latlng);
      lastPicked = point;
      options.onPick?.(point);
    });
  } else {
    const { subject } = view;
    switch (subject.kind) {
      case 'point':
        setView(toLatLng(subject.point), POINT_ZOOM);
        marker(subject.point);
        break;
      case 'circle':
        setView(toLatLng(subject.center), CIRCLE_ZOOM);
        // 円の中心は地点ではないので、印を置かない (4.6)
        L.circle(toLatLng(subject.center), { radius: subject.radiusMeters, className: options.classNames.circle, interactive: false }).addTo(map);
        break;
      case 'area': {
        const initial = view.mode === 'owner' ? { center: view.exact, zoom: CIRCLE_ZOOM } : domestic ? JAPAN_VIEW : WORLD_VIEW;
        setView(toLatLng(initial.center), initial.zoom);
        void options.fetchShape(subject.shapeUrl, aborter.signal).then((geometry) => {
          if (aborter.signal.aborted) return;
          if (geometry === null) {
            shape = 'failed';
            report();
            return;
          }
          const layer = L.geoJSON(geometry, {
            style: () => ({ className: options.classNames.area }),
            interactive: false,
            // 塗りの形（SVG の path）に、見た目のクラス（CSS Modules の名前は変わりうる）とは別の目印を付ける。
            // path は地図に足したときにできるので、足すたびに付ける
            onEachFeature: (_feature, shapeLayer) => {
              shapeLayer.on('add', () => (shapeLayer as Path).getElement()?.setAttribute(AREA_SHAPE_ATTRIBUTE, 'area'));
            },
          }).addTo(map);
          map.fitBounds(layer.getBounds(), { maxZoom });
          shape = 'ready';
          report();
        });
        break;
      }
    }
    // 本人には地点の印も出す。「正確な地点」は公開の印と同じ場所なので重ねない (4.5)
    if (view.mode === 'owner' && !(subject.kind === 'point' && samePoint(subject.point, view.exact))) marker(view.exact);
  }
  report();

  return {
    center: () => {
      const point = pickedPoint(map.getCenter());
      lastPicked = point;
      return point;
    },
    setPickerPoint: (point) => {
      if (point === null) {
        pickerMarker?.remove();
        pickerMarker = null;
        return;
      }
      if (pickerMarker === null) pickerMarker = marker(point);
      else pickerMarker.setLatLng(toLatLng(point));
      // 地図で置いた地点はそのまま。外から来た地点（現在地、保存した地点）へは地図を動かす
      if (!samePoint(point, lastPicked)) setView(toLatLng(point), Math.max(map.getZoom(), POINT_ZOOM));
      lastPicked = point;
    },
    setDomestic: (inside) => {
      const next = maxZoomOf(inside);
      if (next === maxZoom) return;
      maxZoom = next;
      // 画像の層の上限を先に替え、地図の上限を替える（いまの縮尺が上限を超えていれば Leaflet が上限まで戻す）
      tiles.options.maxZoom = next;
      map.setMaxZoom(next);
    },
    destroy: () => {
      aborter.abort();
      map.remove();
    },
  };
}
