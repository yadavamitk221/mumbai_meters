// Who people are: skin, hair and clothing palettes and the outfits seen on a South Mumbai street.
import { A, bit } from './figure';

export interface Look {
  grp: number; // 0 male build, 1 female build
  sx: number; sy: number; sz: number;
  skin: number; hair: number; top: number; bottom: number; shoe: number; accent: number; bits: number; bag: number;
  /** stride length factor (saris and children take shorter steps) */
  strideK: number;
  /** preferred walking speed, m/s */
  speed: number;
}
export const newLook = (): Look => ({ grp: 0, sx: 1, sy: 1, sz: 1, skin: 0, hair: 0, top: 0, bottom: 0, shoe: 0, accent: 0, bits: 0, bag: 0, strideK: 1, speed: 1.3 });

export type Kind =
  | 'office_m' | 'casual_m' | 'kurta_m' | 'dabbawala' | 'police' | 'worker_m' | 'school_m' | 'jogger_m' | 'cricket' | 'vendor_m'
  | 'sari' | 'salwar' | 'burqa' | 'office_f' | 'school_f' | 'jogger_f' | 'tourist_m' | 'tourist_f' | 'elder_m' | 'porter';

const SKIN = [0x8d5a34, 0x9a6540, 0xa9744b, 0xb98558, 0x7b4c2a, 0x6e4224, 0xc49466, 0xa56c42, 0x8a5631, 0xb27c50, 0x94603a, 0xcfa074];
const HAIR = [0x0f0d0c, 0x15110e, 0x1b1511, 0x120f0d, 0x221a14, 0x0d0c0c];
const HAIR_OLD = [0x8f8c87, 0x6a6864, 0xb5b2ac, 0x4b4845];
const SHIRT = [0xe6e3da, 0xd5dde8, 0xbccbdc, 0xdcd4bf, 0xe2d6c3, 0x95a8bc, 0xc8b79d, 0xaebba5, 0x74879c, 0xd6c5c9, 0xe9e1d0, 0xb6c4c0, 0x8a99a6, 0xcdd2d6, 0xd9cdb0, 0xa3b5cf];
const SHIRT_DARK = [0x4f5f78, 0x7a3b36, 0x3d5a4a, 0x5a4a6a, 0x2f3a4a, 0x7a6a4a, 0x2d5a78, 0x84502e];
const TEE = [0x8e2f2a, 0x2f5f8a, 0xd9d6cf, 0x2b2d33, 0x3f7a5a, 0xc98a2b, 0x5a5f68, 0x7a4a8a, 0xc9c1ae, 0x1f4a5a, 0xb35a2a, 0x6f8a3a];
const TROUSER = [0x2b2d33, 0x3a3c42, 0x4b4a45, 0x5a5347, 0x1f2733, 0x6e6a5c, 0x2a3340, 0x35322e, 0x4a4036, 0x25282d];
const JEANS = [0x3b4b63, 0x4a5d78, 0x2c3a50, 0x56687f, 0x33415a];
const KURTA = [0xece8dd, 0xe2d8c0, 0xeeeae0, 0xb9c8d6, 0xcbd6b8, 0xd8c6a0, 0xe8e2d2, 0xc9a66a, 0xd9d9d9, 0x9fb0a0];
const PYJAMA = [0xe9e5da, 0xe0d8c4, 0xeeeae0, 0xd8d4c8];
const SARI = [0xa8203a, 0xbd4a1d, 0xcf9a14, 0x1f7549, 0x14606c, 0x5a2b80, 0xb62a66, 0x22408a, 0x861f2c, 0xd57389, 0x2c8580, 0xe3d5b4, 0xc2571f, 0x7a2a5a, 0x3a7a2a, 0xd8b23a, 0x8a3a1a, 0x2a6a8a];
const BLOUSE = [0x7a1a2a, 0x1f4a3a, 0xc9a23a, 0x2a2a5a, 0x8a2a5a, 0xd8c8a8, 0x1a1a1a, 0xb8432a, 0x2a5a6a];
const SALWAR = [0x3f7f7a, 0xc0668a, 0xd4963a, 0x6a8fc0, 0x864f96, 0x4f965a, 0xd6cfb8, 0xb4433a, 0xe0b8a0, 0x3a5a8a, 0xa8c0a0, 0xd0a0b8, 0x8a2a3a, 0xe8d080];
const DUPATTA = [0xd8b03a, 0xe8e0d0, 0xb82a4a, 0x2a7a6a, 0xe07a90, 0x4a3a8a, 0xd86a2a, 0x8ac0b0, 0xc0c8d8];
const GOLD = [0xc9a23a, 0xb8902e, 0xd4b24a, 0xa8383a, 0x1f5f4a, 0xe0d8c0];
const SHOE = [0x2a1f18, 0x1a1a1a, 0x3a2a1f, 0x4a3828, 0x151515, 0x5a4636];
const SNEAKER = [0xd8d8d4, 0x2a2a2e, 0xc8ccd4, 0x8a2a2a];
const BAG = [0x2a2520, 0x3a2a1c, 0x1c1c20, 0x4a3a2a, 0x2a3040, 0x5a2a22, 0x3a4a3a, 0x20262e];
const BAG_BRIGHT = [0xc0281f, 0x1f8a8a, 0xd8901a, 0x2a4fae, 0xc23a7a, 0x3a9a3a];
const UNIFORM_TOP = [0xe8e8e4, 0xdfe6ee, 0xe8e4d0];
const UNIFORM_BOTTOM = [0x1f2a4a, 0x5a4a30, 0x2a3a2a, 0x3a2a2a];
const PINAFORE = [0x1f2a5a, 0x7a2a2a, 0x2a5a4a, 0x3a5a8a, 0x5a5a60];
const KHAKI = 0x9c8656;
const WHITES = [0xe9e6dc, 0xe4e0d2, 0xeeeae2];

const pick = (arr: number[], r: number) => arr[Math.min(arr.length - 1, Math.floor(r * arr.length))];

/** Fills `L` with an outfit of the given kind, using the random stream `rng`. */
export function makeLook(L: Look, kind: Kind, rng: () => number): Look {
  const r = rng;
  const male = !(kind === 'sari' || kind === 'salwar' || kind === 'burqa' || kind === 'office_f' || kind === 'school_f' || kind === 'jogger_f' || kind === 'tourist_f');
  L.grp = male ? 0 : 1;
  L.skin = pick(SKIN, r());
  L.hair = pick(HAIR, r());
  L.shoe = pick(SHOE, r());
  L.bag = pick(BAG, r());
  L.accent = pick(GOLD, r());
  L.bits = 0;
  L.strideK = 1;
  const hgt = male ? 1.6 + r() * 0.2 : 1.49 + r() * 0.17;
  let sy = hgt / 1.7;
  let build = 0.9 + r() * r() * 0.32 + (r() < 0.12 ? 0.1 : 0);
  L.speed = 1.05 + r() * 0.5;
  if (male && r() < 0.42) L.bits |= bit(A.MOUSTACHE);
  switch (kind) {
    case 'office_m':
      L.top = r() < 0.82 ? pick(SHIRT, r()) : pick(SHIRT_DARK, r()); L.bottom = r() < 0.8 ? pick(TROUSER, r()) : pick(JEANS, r());
      if (r() < 0.45) L.bits |= bit(A.LONGSLEEVE);
      if (r() < 0.22) L.bits |= bit(A.HANDBAG); else if (r() < 0.3) L.bits |= bit(A.BACKPACK);
      L.speed += 0.12;
      break;
    case 'casual_m': case 'tourist_m':
      L.top = r() < 0.6 ? pick(TEE, r()) : pick(SHIRT_DARK, r()); L.bottom = r() < 0.55 ? pick(JEANS, r()) : pick(TROUSER, r());
      if (r() < 0.12) L.bits |= bit(A.SHORTS);
      if (r() < (kind === 'tourist_m' ? 0.5 : 0.18)) L.bits |= bit(A.BACKPACK);
      if (r() < 0.3) L.shoe = pick(SNEAKER, r());
      break;
    case 'elder_m':
      L.top = pick(KURTA, r()); L.bottom = pick(PYJAMA, r()); L.hair = pick(HAIR_OLD, r());
      L.bits |= bit(A.HEM) | bit(A.LONGSLEEVE);
      if (r() < 0.4) L.bits |= bit(A.CAP);
      L.speed = 0.75 + r() * 0.25; sy *= 0.97;
      break;
    case 'kurta_m':
      L.top = pick(KURTA, r()); L.bottom = r() < 0.75 ? pick(PYJAMA, r()) : pick(TROUSER, r());
      L.bits |= bit(A.HEM) | bit(A.LONGSLEEVE);
      if (r() < 0.28) L.bits |= bit(A.CAP);
      if (r() < 0.15) L.hair = pick(HAIR_OLD, r());
      break;
    case 'dabbawala':
      L.top = 0xece8dd; L.bottom = 0xe9e5da;
      L.bits |= bit(A.HEM) | bit(A.LONGSLEEVE) | bit(A.CAP) | bit(A.TRAY) | bit(A.MOUSTACHE);
      L.shoe = 0x3a2a1f; L.speed = 1.45 + r() * 0.25; build = 0.9 + r() * 0.1;
      break;
    case 'police':
      L.top = KHAKI; L.bottom = 0x8f7a4e; L.shoe = 0x18120e;
      L.bits |= bit(A.PCAP) | bit(A.MOUSTACHE);
      sy = (1.7 + r() * 0.1) / 1.7; build = 1.0 + r() * 0.15;
      break;
    case 'worker_m': case 'vendor_m': case 'porter':
      L.top = r() < 0.5 ? pick(SHIRT, r()) : pick(TEE, r()); L.bottom = r() < 0.7 ? pick(TROUSER, r()) : pick(PYJAMA, r());
      if (r() < 0.25) L.bits |= bit(A.SHORTS);
      build = 0.88 + r() * 0.14;
      // a market porter: a long crate of goods balanced on the head, a steady loaded walk
      if (kind === 'porter') { L.bits |= bit(A.TRAY); L.speed = 1.0 + r() * 0.2; }
      break;
    case 'school_m':
      L.top = pick(UNIFORM_TOP, r()); L.bottom = pick(UNIFORM_BOTTOM, r());
      L.bits = bit(A.SHORTS) | bit(A.BACKPACK) | bit(A.CHILD);
      sy = (1.16 + r() * 0.3) / 1.7; build = 0.92 + r() * 0.1; L.strideK = 0.95; L.speed = 1.0 + r() * 0.5;
      L.bag = r() < 0.5 ? pick(BAG_BRIGHT, r()) : pick(BAG, r());
      break;
    case 'jogger_m':
      L.top = pick(TEE, r()); L.bottom = r() < 0.5 ? pick(TROUSER, r()) : 0x25282d; L.shoe = pick(SNEAKER, r());
      if (r() < 0.7) L.bits |= bit(A.SHORTS);
      L.speed = 2.5 + r() * 0.7; build = 0.9 + r() * 0.1;
      break;
    case 'cricket':
      L.top = pick(WHITES, r()); L.bottom = pick(WHITES, r()); L.shoe = 0xd8d8d4;
      if (r() < 0.4) L.bits |= bit(A.LONGSLEEVE);
      build = 0.9 + r() * 0.12;
      break;
    case 'sari':
      L.bottom = pick(SARI, r()); L.top = r() < 0.5 ? pick(BLOUSE, r()) : L.bottom;
      L.bits = bit(A.SARI) | bit(A.PALLU) | bit(r() < 0.55 ? A.BUN : A.PLAIT);
      if (r() < 0.2) L.hair = pick(HAIR_OLD, r());
      if (r() < 0.25) L.bits |= bit(A.HANDBAG);
      L.strideK = 0.78; L.speed = 0.9 + r() * 0.35;
      break;
    case 'salwar':
      L.top = pick(SALWAR, r()); L.bottom = r() < 0.5 ? L.top : r() < 0.5 ? 0xe4dfd2 : pick(SALWAR, r()); L.accent = pick(DUPATTA, r());
      L.bits = bit(A.HEM) | bit(A.DUPATTA) | (r() < 0.5 ? bit(A.LONGSLEEVE) : 0) | (r() < 0.6 ? bit(A.PLAIT) : r() < 0.5 ? bit(A.BUN) : 0);
      if (r() < 0.35) L.bits |= bit(A.HANDBAG);
      L.strideK = 0.9;
      break;
    case 'burqa':
      L.top = 0x16161a; L.bottom = 0x141418; L.accent = 0x1c1c20;
      L.bits = bit(A.SARI) | bit(A.HEM) | bit(A.LONGSLEEVE) | bit(A.SCARF);
      if (r() < 0.3) L.bits |= bit(A.HANDBAG);
      L.strideK = 0.8; L.speed = 0.9 + r() * 0.3;
      break;
    case 'office_f': case 'tourist_f':
      if (r() < 0.6) { L.top = pick(SALWAR, r()); L.bottom = r() < 0.6 ? pick(JEANS, r()) : 0x2a2a30; L.bits = bit(A.HEM); }
      else { L.top = pick(SHIRT, r()); L.bottom = pick(TROUSER, r()); }
      if (r() < 0.4) L.bits |= bit(A.LONGSLEEVE);
      L.bits |= r() < 0.5 ? bit(A.PLAIT) : r() < 0.4 ? bit(A.BUN) : 0;
      if (r() < 0.6) L.bits |= bit(A.HANDBAG); else if (r() < 0.3) L.bits |= bit(A.BACKPACK);
      L.strideK = 0.93;
      break;
    case 'school_f':
      L.top = pick(PINAFORE, r()); L.bottom = 0xe6e6e2; L.shoe = 0x18181a;
      L.bits = bit(A.HEM) | bit(A.SHORTS) | bit(A.BACKPACK) | bit(A.CHILD) | bit(A.PLAIT);
      sy = (1.14 + r() * 0.28) / 1.7; build = 0.92 + r() * 0.08; L.strideK = 0.93; L.speed = 1.0 + r() * 0.45;
      L.bag = r() < 0.5 ? pick(BAG_BRIGHT, r()) : pick(BAG, r());
      break;
    case 'jogger_f':
      L.top = pick(TEE, r()); L.bottom = 0x24262c; L.shoe = pick(SNEAKER, r());
      L.bits = bit(A.BUN);
      L.speed = 2.3 + r() * 0.6; build = 0.9 + r() * 0.08;
      break;
  }
  L.sy = sy; L.sx = sy * build; L.sz = sy * (0.96 + (build - 0.9) * 0.55);
  return L;
}

/** mix of outfits by kind of place: 0 general, 1 office (fort / nariman), 2 bazaar, 3 promenade, 4 station */
const MIX: [Kind, number][][] = [
  [['office_m', 22], ['casual_m', 20], ['kurta_m', 7], ['worker_m', 9], ['elder_m', 4], ['sari', 12], ['salwar', 12], ['office_f', 8], ['burqa', 2], ['school_m', 2], ['school_f', 2]],
  [['office_m', 40], ['casual_m', 12], ['kurta_m', 5], ['worker_m', 5], ['elder_m', 2], ['sari', 8], ['salwar', 12], ['office_f', 14], ['burqa', 1], ['dabbawala', 1]],
  [['office_m', 8], ['casual_m', 15], ['kurta_m', 16], ['worker_m', 13], ['porter', 6], ['elder_m', 6], ['sari', 15], ['salwar', 9], ['office_f', 3], ['burqa', 9], ['school_m', 2], ['school_f', 1]],
  [['office_m', 8], ['casual_m', 26], ['kurta_m', 5], ['elder_m', 6], ['sari', 9], ['salwar', 13], ['office_f', 12], ['burqa', 3], ['jogger_m', 9], ['jogger_f', 5], ['school_m', 2], ['school_f', 2]],
  [['office_m', 34], ['casual_m', 15], ['kurta_m', 7], ['worker_m', 7], ['elder_m', 3], ['sari', 9], ['salwar', 11], ['office_f', 10], ['burqa', 2], ['dabbawala', 2]],
];
const MIX_SUM = MIX.map((m) => m.reduce((s, e) => s + e[1], 0));

export function pickKind(mix: number, rng: () => number, hour: number): Kind {
  const m = MIX[mix];
  let v = rng() * MIX_SUM[mix];
  for (const e of m) { v -= e[1]; if (v <= 0) return adjust(e[0], hour, rng); }
  return 'casual_m';
}
function adjust(k: Kind, hour: number, rng: () => number): Kind {
  // children are in school uniform around school hours only; dabbawalas work the lunch run
  if ((k === 'school_m' || k === 'school_f') && (hour < 6.5 || hour > 18)) return k === 'school_m' ? 'casual_m' : 'salwar';
  if (k === 'dabbawala' && (hour < 9.5 || hour > 15.5)) return 'kurta_m';
  if ((k === 'office_m' || k === 'casual_m') && hour > 10.5 && hour < 13.5 && rng() < 0.05) return 'dabbawala';
  return k;
}

export const BRIGHT_BAGS = BAG_BRIGHT;
