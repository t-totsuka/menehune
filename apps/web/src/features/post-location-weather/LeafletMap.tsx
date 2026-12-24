'use client';
// 地図の部品（design.md「LeafletMap」）(1.6, 1.7, 4.5, 4.6, 5.4–5.7)。表示（公開、本人）と入力の 2 つの使い方を持つ。
// - Leaflet はブラウザだけで読む（描画のあとに leaflet-setup を動的な import で読む。サーバの HTML には入れない）。
//   読む前とスクリプトが動かないときは、説明文（入力では地図の使い方）を地図の枠の中に文字で出す (5.6)
// - 地図が描けたら説明文は読み上げだけに残す (5.5)。地図の画像か区域の形を読めないときは、文字に戻す（画像があとで読めたら地図に戻す。5.6）
// - 出典は右下に、地図の提供元（リンク）と出典の一覧へのリンクを出す (5.7)
// - 入力は、中心に十字の印（aria-hidden）を出し、地図の外の「地図の中心を地点にする」ボタンで中心を地点にする (1.7)
// 地図の設定はサーバの部品から props で受ける（map-config はサーバ専用なので、型だけを読む）
import type { LatLon } from '@menehune/shared';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useT } from '../../platform/i18n-client';
import { fetchAreaShape } from './area-shape';
import styles from './LeafletMap.module.css';
import type { MapConfig } from './map-config';
import type { MapSubject } from './map-subject';
import { createMapView, type MapController, type MapStatus, type MapView } from './map-view';

export type { MapSubject } from './map-subject';

export type LeafletMapProps =
  | {
      readonly mode: 'public';
      readonly subject: MapSubject;
      readonly domestic: boolean;
      /** 地図の内容の説明（place-format の describeMap） */
      readonly description: string;
      readonly config: MapConfig;
    }
  | {
      readonly mode: 'owner';
      readonly subject: MapSubject;
      /** 本人だけに示す地点 (4.5) */
      readonly exact: LatLon;
      readonly domestic: boolean;
      readonly description: string;
      readonly config: MapConfig;
    }
  | {
      readonly mode: 'picker';
      readonly point: LatLon | null;
      readonly onPick: (point: LatLon) => void;
      /** 地点が国内か（地点の確かめの結果）。false なら最大の縮尺を国外の上限にする (5.4)。省くと国内 */
      readonly domestic?: boolean;
      /** 地図の名前と使い方（location.map.label） */
      readonly label: string;
      readonly config: MapConfig;
    };

/** loading：Leaflet か区域の形を読む前。ready：描けた。unavailable：地図の画像、区域の形、Leaflet を読めなかった */
type Status = MapStatus;

function viewOf(props: LeafletMapProps): MapView {
  switch (props.mode) {
    case 'public':
      return { mode: 'public', subject: props.subject, domestic: props.domestic };
    case 'owner':
      return { mode: 'owner', subject: props.subject, exact: props.exact, domestic: props.domestic };
    case 'picker':
      return { mode: 'picker', point: props.point, domestic: props.domestic !== false };
  }
}

/** 地図を作り直す条件。入力の地点と国内かどうかは、作り直さずに印と縮尺の上限を替えるので含めない */
function viewKeyOf(props: LeafletMapProps): string {
  const view = viewOf(props);
  return JSON.stringify([view.mode === 'picker' ? { mode: 'picker' } : view, props.config]);
}

export function LeafletMap(props: LeafletMapProps) {
  const t = useT();
  const containerRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<MapController | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  // 地図ができてから中心のボタンを押せる（Leaflet を読めないときは押せないまま）
  const [hasMap, setHasMap] = useState(false);
  // 地図を作るときと、クリックのときに最新の props を読む
  const propsRef = useRef(props);
  useEffect(() => {
    propsRef.current = props;
  });

  const zoomIn = t('map.zoom-in');
  const zoomOut = t('map.zoom-out');
  const viewKey = `${viewKeyOf(props)}|${zoomIn}|${zoomOut}`;
  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return;
    let cancelled = false;
    let controller: MapController | null = null;
    setStatus('loading');
    import('./leaflet-setup')
      .then((module) => module.setupLeaflet())
      .then((L) => {
        if (cancelled) return;
        const current = propsRef.current;
        controller = createMapView(L, container, {
          view: viewOf(current),
          config: current.config,
          classNames: { circle: styles.circle ?? '', area: styles.area ?? '' },
          fetchShape: fetchAreaShape,
          zoomLabels: { zoomIn, zoomOut },
          onStatus: (next) => {
            if (!cancelled) setStatus(next);
          },
          onPick: (point) => {
            const latest = propsRef.current;
            if (latest.mode === 'picker') latest.onPick(point);
          },
        });
        controllerRef.current = controller;
        setHasMap(true);
      })
      .catch(() => {
        if (!cancelled) setStatus('unavailable');
      });
    return () => {
      cancelled = true;
      controller?.destroy();
      controllerRef.current = null;
      setHasMap(false);
    };
    // 地図を作り直すのは viewKey（使い方、示すもの、設定、ボタンの名前）が変わったときだけ
  }, [viewKey]);

  // 入力の地点が変わったら印を動かす（地図を読む前なら、作るときに最新の地点を使う）
  const pickerPoint = props.mode === 'picker' ? props.point : null;
  const pickerLatitude = pickerPoint?.latitude;
  const pickerLongitude = pickerPoint?.longitude;
  useEffect(() => {
    if (propsRef.current.mode !== 'picker') return;
    controllerRef.current?.setPickerPoint(
      pickerLatitude === undefined || pickerLongitude === undefined ? null : { latitude: pickerLatitude, longitude: pickerLongitude },
    );
  }, [pickerLatitude, pickerLongitude]);

  // 入力の地点が国外とわかったら、最大の縮尺を国外の上限にする（地図を読む前なら、作るときに最新の値を使う）
  const pickerDomestic = props.mode === 'picker' ? props.domestic !== false : true;
  useEffect(() => {
    if (propsRef.current.mode !== 'picker') return;
    controllerRef.current?.setDomestic(pickerDomestic);
  }, [pickerDomestic]);

  const picker = props.mode === 'picker';
  const fallbackText = props.mode === 'picker' ? props.label : props.description;
  const onCenter = () => {
    const controller = controllerRef.current;
    if (controller === null || props.mode !== 'picker') return;
    props.onPick(controller.center());
  };

  return (
    <div className={styles.root}>
      <div className={styles.frame}>
        {/* Leaflet が中身を作る入れ物。入力ではキーボードで動かせる（Leaflet が tabindex を付ける）ので名前を付ける */}
        <div ref={containerRef} className={styles.map} {...(picker ? { role: 'group', 'aria-label': props.label } : {})} />
        {picker && <span className={styles.crosshair} data-crosshair="" aria-hidden="true" />}
        {/* 表示の地図は、描けたあとも説明文を読み上げに残す。入力の地図は入れ物の名前が同じ文なので出さない */}
        {status !== 'ready' ? <p className={styles.fallback} data-state={status}>{fallbackText}</p> : !picker && <p className="visually-hidden">{fallbackText}</p>}
        <p className={styles.attribution}>
          <a href={props.config.attributionUrl}>{props.config.attribution}</a>
          <span aria-hidden="true"> | </span>
          <Link href="/attribution">{t('map.attribution-list')}</Link>
        </p>
      </div>
      {picker && (
        <button type="button" data-variant="secondary" className={styles.center} onClick={onCenter} disabled={!hasMap}>
          {t('location.center')}
        </button>
      )}
    </div>
  );
}
