// Chooses an architectural family, colours and storey heights for every footprint from its zone, size and tags.
import type { Building } from '../../core/types';
import { hash01 } from '../../core/rng';

export type Fam = 'deco' | 'vic' | 'baz' | 'res' | 'office' | 'glass' | 'tower' | 'shed' | 'hut' | 'con' | 'canopy' | 'row' | 'yard';

export interface Style {
  fam: Fam;
  /** wall paint / stone colour, trim colour, accent (shutters, railings, awnings) — sRGB hex */
  tint: number; trim: number; accent: number;
  /** nominal bay width, metres */
  bay: number;
  /** total height, ground storey height, upper storey height, number of upper storeys, top of the last storey */
  H: number; gH: number; fH: number; floors: number; topY: number;
  /** share of windows lit at night, weathering strength 0..1 */
  lit: number; weather: number;
  roof: 'flat' | 'gable' | 'hip' | 'sheet';
  roofTint: number;
  /** sub-type within the family */
  variant: number;
  seed: number;
}

const DECO = [0xe6d9b8, 0xe3cf94, 0xddb6a4, 0xa9c4b0, 0xdcd8cc, 0xc9c6bd, 0xb8c6cc, 0xd9b779, 0xe8dcc4, 0xd8c3a0, 0xc7d1b8, 0xe2c8b0];
const VIC_STONE = [0xc9b38a, 0xbfa77c, 0xa39e94, 0x969b9e, 0xa58f6a, 0xb8a98c, 0xcdbb96, 0x9a9184];
const VIC_PAINT = [0xddd2b5, 0xd8d4c8, 0xe0cfa0, 0xc9b79a, 0xd9c2a8, 0xbfc8c0];
const BAZ = [0x93b5b0, 0xd0ae74, 0xd3a59c, 0xb1c2a6, 0x93a8bf, 0xd4cfc0, 0xd9c486, 0xbd8e74, 0xb9adc0, 0xd8d0b8, 0xc9c0a8, 0xa9c0c4, 0xdcbc98, 0xcdd6c0, 0xd6cdb4, 0xc4c2b8];
const RES = [0xd9d2c0, 0xe0d5b4, 0xd8bfae, 0xc8d0c4, 0xcfc8b8, 0xe3d9c2, 0xc2c9cf, 0xd6c6a4, 0xb9c4b4];
const CONCRETE = [0xb9b5aa, 0xa9a79f, 0xc8c2b2, 0x9c9a94, 0xd0c9b8, 0xbfae94, 0xaab0b2, 0xc4b8a4];
const TOWER = [0xd9d6cc, 0xe0d8c0, 0xd8c8b8, 0xc9c2b2, 0xcfd4d0, 0xe2dccb, 0xd0bfa8];
const GLASSC = [0x6f9aa5, 0x5c7f9e, 0x8a7560, 0x7d8a90, 0x4f7f86, 0x6d8f7a];
// dock sheds: weathered greys, rust and faded blue-green (nothing saturated)
const SHED = [0x8f969a, 0x8a6e5e, 0x84918a, 0xa5a6a1, 0x8c8678, 0x7b858c, 0xa79f8e, 0x7a736b, 0x90897c, 0x7f8c8a];
const HUT = [0x7f9fc0, 0x7fb0a8, 0xd3a3ac, 0xd8c482, 0xd9d6cc, 0xb08872, 0xa3a8a8, 0x9cb88c, 0xc9c2b0, 0x8fadcc, 0xb8b2a4, 0xcfc8b8, 0xbdb6a8];
const ACCENT = [0x3f6f6a, 0x5a4a3a, 0x3d5f86, 0x7a3f35, 0x44594a, 0x6f5a3f, 0x2f4a5a, 0x50505a];
const ROOF_FLAT = [0x8f8a80, 0x9a8f82, 0x7f7c76, 0xa39684, 0x8a6f5e, 0x95847a, 0x77756f, 0xa09a8c];
const ROOF_SHEET = [0x8d9498, 0x9a9c98, 0x828c92, 0x86695a, 0xa39f95, 0x76838c, 0x7d8f8c, 0x8e8a82];
const ROOF_TILE = [0xa4553a, 0x9a4f38, 0xb06446, 0x8f5440];

const pick = <T,>(arr: T[], r: number): T => arr[Math.min(arr.length - 1, Math.floor(r * arr.length))];

function jitter(hex: number, r1: number, r2: number): number {
  const k = 0.9 + r1 * 0.18, w = (r2 - 0.5) * 0.06;
  const c = (v: number, s: number) => Math.max(0, Math.min(255, Math.round(v * k * (1 + s))));
  return (c((hex >> 16) & 255, w) << 16) | (c((hex >> 8) & 255, 0) << 8) | c(hex & 255, -w);
}

export function scale(hex: number, k: number): number {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return (c((hex >> 16) & 255) << 16) | (c((hex >> 8) & 255) << 8) | c(hex & 255);
}

const WAREHOUSE = new Set(['industrial', 'hangar', 'garage', 'warehouse', 'shed', 'service']);

export function styleFor(b: Building): Style {
  const r = (k: number) => hash01(b.id * 7 + 13, k);
  let levels = Math.max(1, b.levels);
  let H = b.height;
  let fh = (H - 1) / levels;
  if (fh > 4.6 || fh < 2.6) { levels = Math.max(1, Math.round((H - 1) / 3.4)); fh = (H - 1) / levels; }
  const zone = b.zone;

  let fam: Fam;
  const f = r(1);
  if (b.kind === 'roof') fam = 'canopy';
  else if (b.kind === 'market_row') fam = 'row';
  else if (b.kind === 'yard') fam = 'yard';
  else if (b.kind === 'infill') fam = 'baz';
  else if (b.kind === 'construction') fam = 'con';
  else if (b.area < 75 && levels <= 2 && zone !== 'fort' && zone !== 'civic' && zone !== 'seafront') fam = 'hut';
  else if ((zone === 'docks' || WAREHOUSE.has(b.kind)) && levels <= 3) fam = b.kind === 'college' || b.kind === 'apartments' || b.kind === 'hospital' ? 'res' : 'shed';
  else if (levels >= 9) {
    if (zone === 'nariman') fam = f < 0.58 ? 'office' : f < 0.85 ? 'glass' : 'tower';
    else if (zone === 'cuffe') fam = f < 0.72 ? 'tower' : f < 0.9 ? 'office' : 'glass';
    else if (zone === 'colaba' || zone === 'bazaar' || zone === 'seafront') fam = f < 0.8 ? 'tower' : 'office';
    else fam = f < 0.55 ? 'office' : f < 0.75 ? 'glass' : 'tower';
    if (b.kind === 'apartments' || b.kind === 'residential' || b.kind === 'hotel') fam = 'tower';
  } else if (zone === 'seafront') fam = 'deco';
  else if (zone === 'fort') fam = f < 0.68 ? 'vic' : f < 0.8 ? 'deco' : f < 0.92 ? 'office' : 'baz';
  else if (zone === 'civic') fam = f < 0.36 ? 'deco' : f < 0.72 ? 'vic' : f < 0.9 ? 'office' : 'res';
  else if (zone === 'bazaar') fam = f < 0.74 ? 'baz' : f < 0.88 ? 'vic' : f < 0.95 ? 'res' : 'office';
  else if (zone === 'colaba') fam = levels <= 2 ? (f < 0.7 ? 'baz' : 'res') : f < 0.3 ? 'baz' : f < 0.58 ? 'deco' : f < 0.72 ? 'vic' : 'res';
  else if (zone === 'nariman' || zone === 'cuffe') fam = levels <= 2 ? (f < 0.5 ? 'res' : 'office') : f < 0.6 ? 'office' : f < 0.75 ? 'glass' : 'res';
  else fam = 'res';
  if ((b.use === 'place_of_worship' || b.use === 'courthouse' || b.use === 'library' || b.use === 'museum') && fam !== 'canopy') fam = 'vic';
  if (b.kind === 'apartments' && (fam === 'office' || fam === 'glass')) fam = 'res';
  if (levels === 1 && (fam === 'glass' || fam === 'deco')) fam = 'res';

  let tint: number, trim: number, bay = 3.2, lit = 0.42, weather = 0.6, roof: Style['roof'] = 'flat';
  let roofTint = pick(ROOF_FLAT, r(6));
  let variant = Math.floor(r(2) * 1000);
  // infill houses stay cheap: no timber galleries (types 2-4 of the bazaar family only)
  if (b.kind === 'infill') variant = variant - (variant % 5) + 2 + (variant % 3);
  let gScale = 1.0;
  switch (fam) {
    case 'deco': tint = pick(DECO, r(3)); trim = r(4) < 0.6 ? 0xeadfc4 : scale(tint, 0.8); bay = 3.4; lit = 0.5; weather = 0.55 + r(5) * 0.4; break;
    case 'vic': {
      const stone = r(3) < 0.62;
      tint = stone ? pick(VIC_STONE, r(7)) : pick(VIC_PAINT, r(7));
      { const rr = (tint >> 16) & 255, bb = tint & 255; trim = stone ? (rr - bb < 22 ? 0xd2c29c : scale(tint, 1.18)) : 0xe6e0d0; } bay = 3.2; gScale = 1.16; lit = 0.32; weather = 0.6 + r(5) * 0.4;
      if (b.use === 'place_of_worship') { tint = 0xe2ddd0; trim = 0xf0ebe0; }
      break;
    }
    case 'baz': tint = pick(BAZ, r(3)); trim = scale(tint, 0.85); bay = 2.8; gScale = 1.06; lit = 0.5; weather = 0.75 + r(5) * 0.25; break;
    case 'res': tint = pick(RES, r(3)); trim = scale(tint, 0.9); bay = 3.2; gScale = 1.04; lit = 0.48; weather = 0.6 + r(5) * 0.4; break;
    case 'office': tint = pick(CONCRETE, r(3)); trim = scale(tint, 1.08); bay = 3.2; gScale = 1.18; lit = 0.2; weather = 0.5 + r(5) * 0.45; break;
    case 'glass': tint = pick(GLASSC, r(3)); trim = 0x6a6f73; bay = 3.2; gScale = 1.2; lit = 0.24; weather = 0.12; break;
    case 'tower': tint = pick(TOWER, r(3)); trim = scale(tint, 0.88); bay = 3.2; gScale = 1.15; lit = 0.46; weather = 0.5 + r(5) * 0.4; break;
    case 'shed': tint = variant % 3 === 0 ? pick(VIC_STONE, r(3)) : pick(SHED, r(3)); trim = 0x6a6a66; bay = 4; lit = 0.08; weather = 0.8 + r(5) * 0.2; roof = 'gable'; roofTint = pick(ROOF_SHEET, r(6)); break;
    case 'hut': tint = pick(HUT, r(3)); trim = 0x8a8a86; bay = 2.6; lit = 0.5; weather = 0.8; roof = 'sheet'; roofTint = r(6) < 0.14 ? 0x3d639a : pick(ROOF_SHEET, r(8)); break;
    case 'row': tint = r(3) < 0.45 ? pick(BAZ, r(7)) : pick(RES, r(7)); trim = scale(tint, 0.85); bay = 2.8; lit = 0.6; weather = 0.8 + r(5) * 0.2; roof = 'sheet'; roofTint = pick(ROOF_SHEET, r(6)); break;
    case 'yard': tint = pick(RES, r(3)); trim = scale(tint, 0.8); bay = 3.2; lit = 0; weather = 1; roofTint = pick([0x8a8378, 0x7d786e, 0x93897a], r(6)); break;
    case 'con': tint = 0x9b978e; trim = 0x8a8a86; lit = 0.03; weather = 0.3; break;
    default: tint = 0xb9b5aa; trim = 0x8a8a86; roofTint = pick(ROOF_SHEET, r(6)); break;
  }
  tint = jitter(tint, r(9), r(10));
  const accent = pick(ACCENT, r(11));

  // storeys
  let parapet = 1.0;
  if (fam === 'hut') { H = Math.max(2.6, H - 1.3); parapet = 0; }
  if (fam === 'shed') { H = Math.max(4.2, H); parapet = 0; }
  if (fam === 'row') parapet = 0;
  let gH: number, fH: number, floors: number, topY: number;
  topY = H - parapet;
  if (fam === 'yard') {
    // a walled yard is all "parapet": the wall stands on the ground and the slab behind it is the yard floor
    topY = 0; gH = 0; floors = 0; fH = 3.2;
  } else if (levels <= 1 || fam === 'shed') {
    gH = topY; floors = 0; fH = 3.2;
    if (fam === 'shed' && topY > 5.2) { gH = 4.2; floors = Math.max(1, Math.round((topY - gH) / 4.2)); fH = (topY - gH) / floors; }
  } else {
    gH = Math.min(4.8, Math.max(2.5, fh * gScale));
    floors = levels - 1;
    fH = (topY - gH) / floors;
  }
  // old colonial blocks with four sides sometimes keep their clay-tile hip roof
  if (fam === 'vic' && b.pts.length === 4 && b.area < 900 && r(12) < 0.45) { roof = 'hip'; roofTint = pick(ROOF_TILE, r(13)); }
  if (fam === 'baz' && b.pts.length === 4 && b.area < 500 && r(12) < 0.3) { roof = 'hip'; roofTint = r(13) < 0.6 ? pick(ROOF_TILE, r(14)) : pick(ROOF_SHEET, r(14)); }

  return { fam, tint, trim, accent, bay, H, gH, fH, floors, topY, lit, weather, roof, roofTint, variant, seed: r(20) };
}

/** sRGB hex -> linear rgb floats */
export function linear(hex: number): [number, number, number] {
  const f = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return [f((hex >> 16) & 255), f((hex >> 8) & 255), f(hex & 255)];
}
