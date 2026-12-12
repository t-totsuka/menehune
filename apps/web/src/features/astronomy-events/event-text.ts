// 天文現象の名前の文言と行の色の区分（design.md「EventText」）(6.2, 6.9)。
// 現象の名前は astro.event.{type}、天体の名前は astro.body.{id} のキーで、選んでいる言語の辞書から引く
import type { AstroEventKind, AstroEventType, BodyId } from '@menehune/astro-core/contract';
import type { MessageKey, Translator } from '@menehune/i18n';

/** 現象の名前に要る項目（API の EventDto の type と bodies と同じ形） */
export interface EventTitleSource {
  readonly type: AstroEventType;
  readonly bodies: readonly BodyId[];
}

/** 行の色の区分に要る項目（API の EventDto の kind と bodies と同じ形） */
export interface EventToneSource {
  readonly kind: AstroEventKind;
  readonly bodies: readonly BodyId[];
}

const MOON_KINDS: ReadonlySet<AstroEventKind> = new Set(['moon-phase', 'moon-apsis', 'moon-declination']);

const bodyName = (body: BodyId | undefined, t: Translator): string => (body === undefined ? '' : t(`astro.body.${body}` satisfies MessageKey));

/**
 * 現象の名前（例「木星が衝」「月と火星が接近」）。{body} は最初の天体、{body1} と {body2} は順の天体の名前 (6.2)。
 * 月相などの差し込みのない文言は、引数を使わずそのまま返る
 */
export function eventTitle(event: EventTitleSource, t: Translator): string {
  const [first, second] = event.bodies;
  const firstName = bodyName(first, t);
  return t(`astro.event.${event.type}` satisfies MessageKey, { body: firstName, body1: firstName, body2: bodyName(second, t) });
}

/** 行の色の区分。月の種類か、天体に月を含めば moon、それ以外は planet */
export function eventTone(event: EventToneSource): 'moon' | 'planet' {
  return MOON_KINDS.has(event.kind) || event.bodies.includes('moon') ? 'moon' : 'planet';
}
