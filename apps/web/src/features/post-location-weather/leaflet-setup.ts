// Leaflet の読み込み（design.md「LeafletMap」の leaflet-setup）(5.4, 5.6)。
// ブラウザだけで読む（LeafletMap が描画のあとに動的な import で読む。サーバの HTML には Leaflet を入れない）。
// Leaflet の CSS と目印の画像は Leaflet のものをそのまま使う。画像はバンドラが URL にするので、
// Leaflet が CSS から画像の場所を推し量る処理（imagePath）を使わず、URL を Icon.Default に渡す
import 'leaflet/dist/leaflet.css';
import * as L from 'leaflet';
import iconRetina from 'leaflet/dist/images/marker-icon-2x.png';
import icon from 'leaflet/dist/images/marker-icon.png';
import shadow from 'leaflet/dist/images/marker-shadow.png';

/** Leaflet の名前空間（地図の部品が使う形） */
export type LeafletModule = typeof L;

type ImageImport = string | { readonly src: string };
const urlOf = (image: ImageImport): string => (typeof image === 'string' ? image : image.src);

let configured = false;

/** 目印の画像を設定した Leaflet を返す（何度呼んでも設定は 1 度だけ） */
export async function setupLeaflet(): Promise<LeafletModule> {
  if (!configured) {
    L.Icon.Default.imagePath = '';
    L.Icon.Default.mergeOptions({ iconUrl: urlOf(icon), iconRetinaUrl: urlOf(iconRetina), shadowUrl: urlOf(shadow) });
    configured = true;
  }
  return L;
}
