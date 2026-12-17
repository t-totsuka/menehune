// 名前の置き場所（design.md「LabelLayout」）の単体テスト (9.1, 9.2, 9.3, 11.4)
import { describe, expect, it } from 'vitest';
import { LABEL_FONT_SIZE, labelBox, placeLabels, type Box, type LabelRequest } from './label-layout';

const BOUNDS: Box = { x0: -220, y0: -220, x1: 220, y1: 220 };
/** テストでは 1 文字を 10 の幅にする */
const measure = (text: string) => Array.from(text).length * 10;

const star = (id: string, x: number, y: number, text = id): LabelRequest => ({ id, text, anchor: { x, y }, anchorRadius: 3, kind: 'star' });

function overlaps(a: Box, b: Box): boolean {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}

describe('placeLabels', () => {
  it('puts the first label at the first candidate: right of the point, slightly below (9.1)', () => {
    const [placed] = placeLabels([star('sirius', 0, 0, 'Sirius')], [], BOUNDS, measure);
    expect(placed).toBeDefined();
    const box = labelBox(placed!, measure);
    expect(box.x0).toBeGreaterThan(3);
    expect(box.y0).toBeGreaterThan(0);
    expect(placed).toMatchObject({ id: 'sirius', text: 'Sirius', kind: 'star' });
  });

  it('moves a label that would overlap a placed one to another candidate (9.1)', () => {
    const placed = placeLabels([star('a', 0, 0, 'Alpha'), star('b', 0, 1, 'Bravo')], [], BOUNDS, measure);
    expect(placed.map((p) => p.id)).toEqual(['a', 'b']);
    const [a, b] = placed.map((p) => labelBox(p, measure)) as [Box, Box];
    expect(overlaps(a, b)).toBe(false);
    // b は a と同じ「右下」には置けない
    const alone = labelBox(placeLabels([star('b', 0, 1, 'Bravo')], [], BOUNDS, measure)[0]!, measure);
    expect(b).not.toEqual(alone);
  });

  it('keeps labels off the obstacles: cardinal letters, body marks and bright star points (9.1)', () => {
    const obstacles: Box[] = [
      { x0: 3, y0: -20, x1: 120, y1: 40 },
      { x0: -10, y0: -10, x1: 10, y1: 10 },
    ];
    const placed = placeLabels([star('a', 0, 0, 'Alpha')], obstacles, BOUNDS, measure);
    expect(placed).toHaveLength(1);
    const box = labelBox(placed[0]!, measure);
    for (const obstacle of obstacles) expect(overlaps(box, obstacle)).toBe(false);
  });

  it('does not return a label that fits nowhere, and goes on with the next (9.2)', () => {
    const wall: Box = { x0: -200, y0: -200, x1: 200, y1: 150 };
    const placed = placeLabels([star('hidden', 0, 0, 'Hidden'), star('free', 0, 190, 'Free')], [wall], BOUNDS, measure);
    expect(placed.map((p) => p.id)).toEqual(['free']);
  });

  it('places in the order of the requests: earlier requests win the better place (9.3)', () => {
    const requests = [star('first', 0, 0, 'First'), star('second', 0, 0, 'Second')];
    const [first] = placeLabels(requests, [], BOUNDS, measure);
    const [alone] = placeLabels([requests[0]!], [], BOUNDS, measure);
    expect(first).toEqual(alone);
  });

  it('shifts a label back inside the bounds sideways (9.1)', () => {
    const [placed] = placeLabels([star('edge', 215, 0, 'Edge')], [], BOUNDS, measure);
    const box = labelBox(placed!, measure);
    expect(box.x1).toBeLessThanOrEqual(BOUNDS.x1);
    expect(box.x0).toBeGreaterThanOrEqual(BOUNDS.x0);
  });

  it('centres a constellation name on its anchor when it is free (6.6)', () => {
    const [placed] = placeLabels([{ id: 'ori', text: 'Orion', anchor: { x: 50, y: 60 }, anchorRadius: 0, kind: 'constellation' }], [], BOUNDS, measure);
    const box = labelBox(placed!, measure);
    expect((box.x0 + box.x1) / 2).toBeCloseTo(50, 10);
    expect((box.y0 + box.y1) / 2).toBeCloseTo(60, 10);
    expect(LABEL_FONT_SIZE.constellation).toBeLessThan(LABEL_FONT_SIZE.star);
  });

  it('returns the same result for the same input (11.4)', () => {
    const requests: LabelRequest[] = [
      { id: 'moon', text: 'Moon', anchor: { x: 10, y: 10 }, anchorRadius: 7, kind: 'body' },
      ...Array.from({ length: 30 }, (_, i) => star(`s${i}`, (i % 6) * 12 - 30, Math.floor(i / 6) * 9 - 20, `Star ${i}`)),
      { id: 'ori', text: 'Orion', anchor: { x: 0, y: 0 }, anchorRadius: 0, kind: 'constellation' },
    ];
    const once = placeLabels(requests, [], BOUNDS, measure);
    expect(placeLabels(requests, [], BOUNDS, measure)).toEqual(once);
    const boxes = once.map((p) => labelBox(p, measure));
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) expect(overlaps(boxes[i]!, boxes[j]!), `${once[i]?.id} ${once[j]?.id}`).toBe(false);
    }
  });
});
