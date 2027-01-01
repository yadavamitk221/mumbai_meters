import type * as THREE from 'three';
import type { GameContext, Building, Vec2 } from '../../core/types';
import type { City } from '../../core/city';
import type { Builder, Frame } from './kit';
import { stone, glass, metal } from './kit';
import type { SignStyle } from './signs';

export interface LandmarkEntry { key: string; name: string; x: number; z: number; height: number; radius: number }

/** What every landmark builder gets. */
export interface Lm {
  ctx: GameContext;
  city: City;
  /** a fresh Builder with a deterministic random stream */
  builder(label: string): Builder;
  /** turn a Builder into a mesh in the scene, placed by the frame (null = geometry already in world coordinates) */
  emit(key: string, b: Builder, f: Frame | null): THREE.Mesh | null;
  /** a lettered board centred at (x, y, z) in the frame's local coordinates, facing local +Z turned by ry (generic / fictional lettering only) */
  sign(f: Frame | null, x: number, y: number, z: number, ry: number, w: number, h: number, text: string, style?: SignStyle): void;
  /** register for api.list() */
  entry(e: LandmarkEntry): void;
  /** mark building ids as drawn */
  claim(ids: number[]): void;
  claimed(id: number): boolean;
}

export function one(lm: Lm, key: string): Building | null {
  const b = lm.city.landmark(key);
  return b.length ? b[0] : null;
}

export function radiusOf(pts: Vec2[], cx: number, cz: number): number {
  let r = 0;
  for (const p of pts) r = Math.max(r, Math.hypot(p[0] - cx, p[1] - cz));
  return r;
}

/** Collider for a box given in a frame's local coordinates. */
export function collideRect(lm: Lm, f: Frame, x0: number, z0: number, x1: number, z1: number): void {
  lm.ctx.collision.addPolygon([f.toWorld(x0, z0), f.toWorld(x1, z0), f.toWorld(x1, z1), f.toWorld(x0, z1)], 'prop');
}
export function collideCircle(lm: Lm, f: Frame, x: number, z: number, r: number): void {
  const p = f.toWorld(x, z);
  lm.ctx.collision.addCircle(p[0], p[1], r, 'prop');
}

// ---- the shared palette (sRGB hex). Muted, weathered, tropical.
export const PAL = {
  // Kurla / Kharodi basalt: the honey-yellow stone of the Gateway and the Fort
  basaltYellow: 0xb39a68,
  basaltYellowDark: 0x8f7a52,
  basaltYellowLight: 0xc9b283,
  // Malad stone: warm buff used on Victorian Gothic buildings
  buff: 0xb9a582,
  buffLight: 0xd0c09c,
  buffDark: 0x94825f,
  // blue-grey Kurla basalt of the museum, police HQ, Taj
  basaltGrey: 0x6f6c66,
  basaltGreyLight: 0x8c8880,
  basaltBlue: 0x5d6468,
  // Porbandar limestone / white trims
  limestone: 0xd8d2c0,
  white: 0xe6e2d6,
  lime: 0xddd8c8,
  redSandstone: 0x9a5a45,
  tile: 0x9c5038,
  tileDark: 0x7a4030,
  domeRed: 0xa3482f,
  domeWhite: 0xddd9cc,
  slate: 0x4c4f55,
  concrete: 0xa9a59a,
  concreteDark: 0x7d7a72,
  teak: 0x4a3324,
  iron: 0x2a2c2e,
  roof: 0x6a6760,
};

export const ROOF = stone(PAL.roof, { weather: 0.9, rough: 0.95 });
export const TILE = stone(PAL.tile, { weather: 0.9, rough: 0.9, ribs: 0.32 });
export const DARK = stone(0x1a1815, { weather: 0.2, rough: 1 });
export const IRON = metal(PAL.iron, 0.6, 0.5);
export const WINDOW = glass(0x1b262d, { lit: 0.45, mx: 0.6, my: 0.9 });
