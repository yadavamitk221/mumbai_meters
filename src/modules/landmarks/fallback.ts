import type { Lm } from './common';
import { PAL, ROOF, radiusOf } from './common';
import { grid, stone } from './kit';

/** Plain styled block for any landmark / stadium footprint that no builder claimed, so the city never has a hole. */
export function buildFallback(lm: Lm): void {
  const left = lm.city.buildings.filter((b) => (b.landmark || b.kind === 'stadium') && !lm.claimed(b.id));
  if (!left.length) return;
  const b = lm.builder('fallback');
  const wall = grid(PAL.concrete, 3.4, 3.4, 0.55, 0.5, 0);
  const seen = new Set<string>();
  for (const bd of left) {
    b.prism(bd.pts, 0, bd.height, wall, ROOF);
    b.prism(bd.pts, bd.height, 0.9, stone(PAL.concreteDark), null);
    lm.claim([bd.id]);
    if (bd.landmark && !seen.has(bd.landmark)) {
      seen.add(bd.landmark);
      lm.entry({ key: bd.landmark, name: bd.name.split(/[-;]/)[0].trim() || bd.landmark, x: bd.c[0], z: bd.c[1], height: bd.height, radius: radiusOf(bd.pts, bd.c[0], bd.c[1]) });
    }
  }
  lm.emit('fallback', b, null);
}
