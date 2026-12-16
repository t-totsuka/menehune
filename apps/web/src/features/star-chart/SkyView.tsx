'use client';
// 全天図（design.md「SkyView」）(5.2, 5.5, 5.6, 6.6, 7.2, 7.3, 8.1, 8.3, 10.1, 10.5, 13.3, 13.4, 14.1)。
// 正方形の枠に、下から Canvas（空の円、星座線、恒星）と SVG（地平線、方位の文字、天体の印と名前、恒星と星座の名前）を
// 重ねる。図は半径 190（REFERENCE_RADIUS）で組み立て、SVG は viewBox で、Canvas は変換で枠の大きさに合わせる。
// Canvas には CSS が効かないので、色はトークンを getComputedStyle で読む。テーマ（<html data-theme>）と
// OS の配色と枠の大きさが変わったら描き直す。
// 枠は 1 枚の画像（role="img"）として読み上げ、代替テキストは describeSky の文（Canvas と SVG は読み上げない）。
// 外側の SkyView は星表を 1 度だけ読み込み、StarChart から next/dynamic（ssr: false）で読まれる
import type { BodyId, SkySnapshot } from '@menehune/astro-core/contract';
import { loadStarCatalog, type MagnitudeLimit, type StarCatalog } from '@menehune/star-catalog';
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useT } from '../../platform/i18n-client';
import { LoadError } from '../astronomy-events/LoadError';
import { captionOf, describeSky } from './describe';
import { LABEL_FONT_SIZE, type LabelKind, type MeasureText } from './label-layout';
import { BODY_MARK, CARDINAL_FONT_SIZE, REFERENCE_RADIUS, SUN_RAY_OUTER, VIEW_HALF_RATIO, buildScene, type SkyScene } from './scene';
import styles from './SkyView.module.css';

/** 図の半分の大きさ（viewBox の単位）。方位の文字の分だけ地平線の外を空ける */
const HALF = REFERENCE_RADIUS * VIEW_HALF_RATIO;
const VIEW_BOX = `${-HALF} ${-HALF} ${2 * HALF} ${2 * HALF}`;
/** 太陽の円と光線の内側の端（モック集と同じ） */
const SUN_DISC = 5.5;
const SUN_RAY_INNER = 8;
const SUN_RAYS = 8;
const FALLBACK_FONT = 'sans-serif';

type BodyKind = 'sun' | 'moon' | 'planet';
const bodyKind = (id: BodyId): BodyKind => (id === 'sun' || id === 'moon' ? id : 'planet');

/**
 * 昼間に恒星、星座線、恒星と星座の名前を淡くする不透明度（8.1）。夜と同じ色のまま重ねる量を減らすので、
 * どのテーマでも夜より空の色に近くなる。Canvas（globalAlpha）と SVG（名前のまとまりの opacity）の両方に使う。
 * 太陽、月、惑星と方位の文字は淡くしない（8.2）
 */
export const DAYTIME_OPACITY = 0.45;

/** Canvas に描く色（トークン） */
interface Palette {
  readonly sky: string;
  readonly star: string;
  readonly line: string;
}

function readPalette(): Palette {
  const style = getComputedStyle(document.documentElement);
  const token = (name: string) => style.getPropertyValue(name).trim();
  return { sky: token('--color-bg'), star: token('--color-text'), line: token('--color-border') };
}

const FONT_STYLE: Readonly<Record<LabelKind, string>> = { body: 'bold ', star: '', constellation: 'italic ' };

/** 名前の文字の幅。Canvas の measureText で測り、使えなければ文字の数から見積もる */
function createMeasure(): MeasureText {
  const context = document.createElement('canvas').getContext('2d');
  const family = getComputedStyle(document.documentElement).getPropertyValue('--font-body').trim() || FALLBACK_FONT;
  return (text, kind) => {
    const size = LABEL_FONT_SIZE[kind];
    if (context === null) return Array.from(text).reduce((width, ch) => width + (ch.charCodeAt(0) > 0xff ? size : size * 0.6), 0);
    context.font = `${FONT_STYLE[kind]}${size}px ${family}`;
    return context.measureText(text).width;
  };
}

/** Canvas に空の円、星座線、恒星を描く。昼間は恒星と線を、夜と同じ色で不透明度を下げて描く（8.1） */
function drawCanvas(canvas: HTMLCanvasElement, frame: HTMLElement, scene: SkyScene) {
  const size = frame.clientWidth || 2 * HALF;
  const ratio = typeof window.devicePixelRatio === 'number' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
  const pixels = Math.round(size * ratio);
  if (canvas.width !== pixels) canvas.width = pixels;
  if (canvas.height !== pixels) canvas.height = pixels;
  const context = canvas.getContext('2d');
  if (context === null) return;
  const palette = readPalette();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, pixels, pixels);
  const scale = pixels / (2 * HALF);
  context.setTransform(scale, 0, 0, scale, pixels / 2, pixels / 2);
  // 前の描画の不透明度を残さない（空の円は昼も夜も不透明）
  context.globalAlpha = 1;

  context.beginPath();
  context.arc(0, 0, REFERENCE_RADIUS, 0, Math.PI * 2);
  context.fillStyle = palette.sky;
  context.fill();

  context.beginPath();
  for (const { x1, y1, x2, y2 } of scene.segments) {
    context.moveTo(x1, y1);
    context.lineTo(x2, y2);
  }
  context.lineWidth = 1;
  context.strokeStyle = palette.line;
  context.globalAlpha = scene.daytime ? DAYTIME_OPACITY : 1;
  context.stroke();

  context.fillStyle = palette.star;
  context.beginPath();
  for (const { x, y, r } of scene.stars) {
    context.moveTo(x + r, y);
    context.arc(x, y, r, 0, Math.PI * 2);
  }
  context.fill();
}

const fmt = (value: number): string => String(Math.round(value * 100) / 100);

function BodyMark({ id, x, y }: { readonly id: BodyId; readonly x: number; readonly y: number }) {
  const kind = bodyKind(id);
  if (kind === 'moon') return <circle className={styles.bodyMark} cx={fmt(x)} cy={fmt(y)} r={BODY_MARK} />;
  if (kind === 'sun') {
    const rays = Array.from({ length: SUN_RAYS }, (_, i) => {
      const a = (i * 2 * Math.PI) / SUN_RAYS;
      return `M ${fmt(x + SUN_RAY_INNER * Math.sin(a))} ${fmt(y - SUN_RAY_INNER * Math.cos(a))} L ${fmt(x + SUN_RAY_OUTER * Math.sin(a))} ${fmt(y - SUN_RAY_OUTER * Math.cos(a))}`;
    });
    return (
      <>
        <path className={styles.sunRays} d={rays.join(' ')} />
        <circle className={styles.bodyMark} cx={fmt(x)} cy={fmt(y)} r={SUN_DISC} />
      </>
    );
  }
  const m = BODY_MARK;
  return <path className={styles.bodyMark} d={`M ${fmt(x)} ${fmt(y - m)} L ${fmt(x + m)} ${fmt(y)} L ${fmt(x)} ${fmt(y + m)} L ${fmt(x - m)} ${fmt(y)} Z`} />;
}

const LABEL_CLASS: Readonly<Record<LabelKind, string | undefined>> = {
  body: styles.bodyLabel,
  star: styles.starLabel,
  constellation: styles.constellationLabel,
};

export interface SkyFigureProps {
  readonly catalog: StarCatalog;
  readonly sky: SkySnapshot;
  readonly limit: MagnitudeLimit;
  /** 表示用に書式を整えた日時 */
  readonly dateTime: string;
  /** placeLabelOf の文 */
  readonly placeLabel: string;
}

/** 星表と空の様子を受けて描く内側の部品 */
export function SkyFigure({ catalog, sky, limit, dateTime, placeLabel }: SkyFigureProps) {
  const t = useT();
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [redraws, redraw] = useReducer((n: number) => n + 1, 0);
  const measure = useMemo(() => createMeasure(), []);
  const scene = useMemo(() => buildScene({ catalog, sky, limit, radius: REFERENCE_RADIUS, t, measure }), [catalog, sky, limit, t, measure]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const frame = frameRef.current;
    if (canvas !== null && frame !== null) drawCanvas(canvas, frame, scene);
  }, [scene, redraws]);

  // テーマの属性、OS の配色、枠の大きさの変化で描き直す（5.6, 13.3）
  useEffect(() => {
    const themeObserver = new MutationObserver(redraw);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    const media = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    media?.addEventListener('change', redraw);
    const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(redraw) : null;
    if (frameRef.current !== null) resizeObserver?.observe(frameRef.current);
    return () => {
      themeObserver.disconnect();
      media?.removeEventListener('change', redraw);
      resizeObserver?.disconnect();
    };
  }, []);

  const context = { dateTime, placeLabel, t };
  /** 昼間に淡くする名前のまとまりの不透明度（夜は付けない） */
  const dimmed = scene.daytime ? DAYTIME_OPACITY : undefined;
  const bodyLabels = new Map(scene.labels.filter((label) => label.kind === 'body').map((label) => [label.id, label]));
  const otherLabels = (kind: LabelKind) => scene.labels.filter((label) => label.kind === kind);
  const labelText = (label: SkyScene['labels'][number]) => (
    <text key={label.id} className={LABEL_CLASS[label.kind]} data-label={label.kind} x={fmt(label.x)} y={fmt(label.y)} fontSize={LABEL_FONT_SIZE[label.kind]}>
      {label.text}
    </text>
  );

  return (
    <figure className={styles.figure}>
      <div ref={frameRef} className={styles.frame} data-daytime={scene.daytime ? '' : undefined} role="img" aria-label={describeSky(scene, context)}>
        <canvas ref={canvasRef} className={styles.layer} aria-hidden="true" />
        <svg className={styles.layer} viewBox={VIEW_BOX} aria-hidden="true" focusable="false">
          <circle className={styles.horizon} data-horizon="" cx={0} cy={0} r={REFERENCE_RADIUS} />
          <g data-layer="constellation-labels" opacity={dimmed}>
            {otherLabels('constellation').map(labelText)}
          </g>
          <g data-layer="star-labels" opacity={dimmed}>
            {otherLabels('star').map(labelText)}
          </g>
          {scene.bodies.map((body) => {
            const label = bodyLabels.get(`body:${body.id}`);
            return (
              <g key={body.id} className={styles.body} data-body={body.id} data-kind={bodyKind(body.id)}>
                <BodyMark id={body.id} x={body.x} y={body.y} />
                {label && labelText(label)}
              </g>
            );
          })}
          <g>
            {scene.cardinals.map((cardinal) => (
              <text
                key={cardinal.direction}
                className={styles.cardinal}
                data-direction={cardinal.direction}
                x={fmt(cardinal.x)}
                y={fmt(cardinal.y)}
                fontSize={CARDINAL_FONT_SIZE}
                textAnchor="middle"
                dominantBaseline="central"
              >
                {cardinal.text}
              </text>
            ))}
          </g>
        </svg>
      </div>
      <figcaption className={styles.caption}>{captionOf(context)}</figcaption>
      {scene.daytime && <p className={styles.note}>{t('sky.daytime-note')}</p>}
    </figure>
  );
}

export interface SkyViewProps {
  readonly sky: SkySnapshot;
  readonly limit: MagnitudeLimit;
  readonly dateTime: string;
  readonly placeLabel: string;
}

type CatalogState = { readonly status: 'loading' } | { readonly status: 'ready'; readonly catalog: StarCatalog } | { readonly status: 'error' };

/** 星表を 1 度だけ読み込み、全天図を描く外側の部品（13.4, 14.1） */
export function SkyView({ sky, limit, dateTime, placeLabel }: SkyViewProps) {
  const t = useT();
  const [state, setState] = useState<CatalogState>({ status: 'loading' });

  useEffect(() => {
    let active = true;
    loadStarCatalog().then(
      (catalog) => {
        if (active) setState({ status: 'ready', catalog });
      },
      () => {
        if (active) setState({ status: 'error' });
      },
    );
    return () => {
      active = false;
    };
  }, []);

  if (state.status === 'loading') {
    return (
      <p className={styles.loading} role="status">
        {t('sky.loading')}
      </p>
    );
  }
  if (state.status === 'error') return <LoadError messageKey="error.fetch" />;
  return <SkyFigure catalog={state.catalog} sky={sky} limit={limit} dateTime={dateTime} placeLabel={placeLabel} />;
}

export default SkyView;
