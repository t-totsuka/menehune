// 投稿の位置と天気の機能の入口（design.md「File Structure Plan」の index.ts）。070 の画面（posts-comments）が使う
// 部品と型だけを書き出す。070 の投稿のフォーム（PostForm）とカード（PostCard、MyPostList）は Client の部品なので、
// ここから読むものは Client でも読めるもの（位置の欄、カードの地名、欄の値の部品、型）に限る。
// サーバでしか読めない「場所と空のようす」（PlaceAndSky。next/headers に依存する）と地図の設定の読み込み（loadMapConfig。
// サーバの環境変数を読む）はここに入れず、投稿の詳細、作成、編集のページ（app/posts、サーバ）が各ファイルから読む。
// 型だけの書き出しは JS に残らないので、サーバの部品の props の型も書き出す
export { LocationField, type LocationFieldProps } from './LocationField';
export { PlaceLine, type PlaceLineProps } from './PlaceLine';
export { initialLocationValue, toLocationInput, type LocationFieldValue, type LocationInputResult } from './location-form-value';
export type { MapConfig } from './map-config';
export type { PlaceAndSkyLocation, PlaceAndSkyProps } from './PlaceAndSky';
