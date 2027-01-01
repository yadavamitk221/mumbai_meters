// Gateway of India: 26 m triumphal arch in honey-yellow Kharodi basalt on the Apollo Bunder waterfront.
// Central block with the great pointed arch, four octagonal corner turrets, a low dome; two lower side halls with
// smaller arches and jali screens. Symmetrical front / back, so one half is built and stamped twice.
import type { Lm } from './common';
import { one, radiusOf, collideCircle } from './common';
import { Builder, frameOf, stone, rectRing } from './kit';
import type { Opening } from './kit';
import { domedTurret } from './saracenic';
import type { SaraPaints } from './saracenic';

export function buildGateway(lm: Lm): void {
  const bd = one(lm, 'gateway');
  if (!bd) return;
  // front = the harbour side (south-east)
  const f = frameOf(bd.pts, [0.62, 0.79]);
  const b = lm.builder('gateway');

  const W = stone(0xbfa474, { weather: 0.95, course: 0.46, flood: 1 });
  const T = stone(0xd0b88a, { weather: 0.8, flood: 1 });
  const TD = stone(0x9c8358, { weather: 0.9, flood: 0.9 });
  const IN = stone(0x8d7851, { weather: 0.6, course: 0.46, flood: 0.75 });
  const J = stone(0xae9566, { weather: 0.7, jali: 0.26, flood: 0.8 });
  const DOME = stone(0xa8906a, { weather: 1, flood: 0.7, rough: 0.95 });
  const FLOOR = stone(0x8b8474, { weather: 0.8, course: 0 });
  const SP: SaraPaints = { wall: W, trim: T, dome: DOME, shade: stone(0x2a2620, { weather: 0.3, flood: 0.5 }), gold: T, glass: J };

  const zc = f.d / 2;                 // half depth of the central block
  const xw = f.w / 2;                 // outer end of the side halls
  const zw = Math.max(...f.ring.filter((p) => Math.abs(p[0]) > xw - 1).map((p) => Math.abs(p[1]))); // half depth of the halls
  const xc = 9.8;                     // half width of the central block
  const H = 19.6;                     // central wall top
  const HW = 13.2;                    // side hall wall top

  const bigArch: Opening = { w: 8.4, sill: 0, spring: 8.7, arch: 'pointed', k: 0.82, segs: 14 };
  const hallArch: Opening = { w: 4.8, sill: 0, spring: 5.3, arch: 'pointed', k: 0.82, segs: 10 };
  const jaliWin: Opening = { w: 1.7, sill: 0.55, spring: 1.75, arch: 'pointed', k: 0.8, segs: 6 };

  // ---------------------------------------------------------------- one half (front, +z)
  const half = new Builder(b.rand);
  // central front
  half.wall([xc, zc], [-xc, zc], 0, (len) => {
    // two orders: the outer arch, then a slightly smaller inner arch that carries the vault through to the middle
    half.panel(0, 0, len, 15.4, bigArch, 0.9, W, null, T);
    half.push().move(0, 0, -0.9);
    half.panel(len / 2 - bigArch.w / 2 - 0.01, 0, bigArch.w + 0.02, 15.1, { ...bigArch, w: 7.2, spring: 8.5 }, zc - 0.88, W, null, IN);
    half.pop();
    // frieze of jali windows over the arch
    const n = 5, bw = len / n;
    for (let i = 0; i < n; i++) half.panel(i * bw, 15.4, bw, H - 15.4, jaliWin, 0.35, W, J);
    // rectangular frame round the arch, stepped archivolt bands, string courses
    const cxm = len / 2;
    for (const s of [-1, 1]) {
      half.box(cxm + s * 5.55, 0, 0.14, 0.7, 15.0, 0.3, T);
      half.box(cxm + s * 4.45, 0, 0.09, 0.35, 8.7, 0.2, TD);
      // rosette in each spandrel
      half.push().move(cxm + s * 3.55, 13.1, 0).tilt(Math.PI / 2);
      half.cyl(0, 0, 0, 0.75, 0.6, 0.22, T, 10);
      half.cyl(0, 0.2, 0, 0.32, 0.2, 0.16, TD, 8);
      half.pop();
      // plinth either side of the opening
      half.box(cxm + s * 7.1, 0, 0.2, 5.4, 1.1, 0.42, TD);
      half.box(cxm + s * 7.1, 1.1, 0.12, 5.4, 0.25, 0.26, T);
      // small blind niche on each pier
      half.box(cxm + s * 7.6, 3.2, 0.06, 1.5, 0.18, 0.16, T);
      half.box(cxm + s * 7.6, 8.4, 0.06, 1.5, 0.18, 0.16, T);
    }
    half.box(cxm, 15.0, 0.16, 11.8, 0.5, 0.34, T);
    half.box(cxm, 15.5, 0.1, len, 0.22, 0.22, TD);
    // bracketed eave and parapet
    half.eave(-1.3, len + 1.3, H, 1.35, 0.55, 0.16, T, 1.25, TD);
    half.box(cxm, H, -0.3, len, 1.5, 0.6, W);
    half.box(cxm, H + 1.5, -0.3, len + 0.2, 0.22, 0.75, T);
    const m = 9;
    for (let i = 0; i < m; i++) half.box((i + 0.5) * (len / m), H + 1.72, -0.3, 0.9, 0.55, 0.4, T);
  });
  // side halls, front
  for (const s of [-1, 1]) {
    const a: [number, number] = s > 0 ? [xw, zw] : [-xc, zw], c: [number, number] = s > 0 ? [xc, zw] : [-xw, zw];
    half.wall(a, c, 0, (len) => {
      half.panel(0, 0, len, 9.9, { ...hallArch }, 0.6, W, null, T);
      half.push().move(0, 0, -0.6);
      half.panel(len / 2 - hallArch.w / 2 - 0.01, 0, hallArch.w + 0.02, 9.2, { ...hallArch, w: 4.0, spring: 5.15 }, zw - 0.58, W, null, IN);
      half.pop();
      const n = 3, bw = len / n;
      for (let i = 0; i < n; i++) half.panel(i * bw, 9.9, bw, HW - 9.9, { ...jaliWin, w: 1.9, spring: 1.9 }, 0.3, W, J);
      const cxm = len / 2;
      for (const q of [-1, 1]) {
        half.box(cxm + q * 3.25, 0, 0.1, 0.5, 9.5, 0.22, T);
        half.box(cxm + q * 4.75, 0, 0.18, 2.4, 1.1, 0.38, TD);
        half.box(cxm + q * 4.75, 1.1, 0.1, 2.4, 0.25, 0.22, T);
      }
      half.box(cxm, 9.45, 0.12, 7.0, 0.45, 0.26, T);
      half.eave(s > 0 ? 0 : -1.0, s > 0 ? len + 1.0 : len, HW, 1.0, 0.42, 0.14, T, 1.2, TD);
      half.box(cxm, HW, -0.25, len, 1.15, 0.5, W);
      half.box(cxm, HW + 1.15, -0.25, len + 0.1, 0.2, 0.62, T);
    });
    // the strip of the central block's flank that shows beside the hall, and its flank above the hall roof
    const fa: [number, number] = s > 0 ? [xc, 0] : [-xc, zc], fb: [number, number] = s > 0 ? [xc, zc] : [-xc, 0];
    half.wall(fa, fb, 0, (len) => {
      half.panel(0, 0, len, 15.4, undefined, 0, W, null);
      half.panel(0, 15.4, len, H - 15.4, { ...jaliWin, w: 1.7 }, 0.35, W, J);
      half.box(len / 2, 15.5, 0.1, len, 0.22, 0.22, TD);
      half.eave(s > 0 ? -1.3 : 0, s > 0 ? len : len + 1.3, H, 1.35, 0.55, 0.16, T, 1.25, TD);
      half.box(len / 2, H, -0.3, len, 1.5, 0.6, W);
      half.box(len / 2, H + 1.5, -0.3, len, 0.22, 0.75, T);
    });
    // corner turret: octagonal shaft with bands, open kiosk and a ribbed cap
    const tx = s * (xc - 0.15), tz = zc - 0.35;
    domedTurret(half, tx, tz, 1.8, H + 2.0, SP, [6.2, 11.2, 15.5, 19.2]);
  }
  // wall thickness: the vault carries on to the middle, floor slab of the passage
  b.stamp(half);
  b.push().turn(Math.PI).stamp(half).pop();

  // ---------------------------------------------------------------- the two ends of the side halls
  const end = new Builder(b.rand);
  end.wall([xw, -zw], [xw, zw], 0, (len) => {
    end.panel(0, 0, len, 9.9, { ...hallArch, w: 4.4 }, 1.6, W, IN, IN);
    const n = 3, bw = len / n;
    for (let i = 0; i < n; i++) end.panel(i * bw, 9.9, bw, HW - 9.9, { ...jaliWin, w: 1.9, spring: 1.9 }, 0.3, W, J);
    for (const q of [-1, 1]) {
      end.box(len / 2 + q * 3.0, 0, 0.1, 0.5, 9.5, 0.22, T);
      end.box(len / 2 + q * 5.0, 0, 0.18, 3.6, 1.1, 0.38, TD);
    }
    end.box(len / 2, 9.45, 0.12, 6.6, 0.45, 0.26, T);
    end.eave(-1.0, len + 1.0, HW, 1.0, 0.42, 0.14, T, 1.2, TD);
    end.box(len / 2, HW, -0.25, len, 1.15, 0.5, W);
    end.box(len / 2, HW + 1.15, -0.25, len + 0.1, 0.2, 0.62, T);
  });
  end.poly(rectRing(xc, -zw, xw, zw), HW + 0.4, TD);
  // small pinnacles on the outer corners
  for (const q of [-1, 1]) {
    end.ngon(xw - 0.45, HW + 1.1, q * (zw - 0.45), 0.55, 0.5, 1.5, T, 8);
    end.dome(xw - 0.45, HW + 2.6, q * (zw - 0.45), 0.6, DOME, { shape: 'onion', seg: 8, rows: 5 });
  }
  b.stamp(end);
  b.push().turn(Math.PI).stamp(end).pop();

  // ---------------------------------------------------------------- roof, drum and the low central dome
  b.poly(rectRing(-xc, -zc, xc, zc), H + 0.6, TD);
  b.ngon(0, H + 0.6, 0, 8.3, 8.1, 1.9, W, 16);
  b.ngon(0, H + 2.5, 0, 8.45, 8.45, 0.3, T, 16);
  const dh = b.dome(0, H + 2.8, 0, 7.6, DOME, { shape: 'low', h: 3.7, seg: 32, ribs: 16, ribAmp: 0.02 });
  b.finial(0, H + 2.8 + dh - 0.1, 0, 0.5, 1.6, T);
  // paving under the arches (just above the surrounding ground)
  b.box(0, 0, 0, bigArch.w + 0.4, 0.24, f.d + 0.6, FLOOR);
  for (const s of [-1, 1]) b.box(s * (xc + xw) / 2, 0, 0, hallArch.w + 0.4, 0.24, zw * 2 + 0.6, FLOOR);

  lm.emit('gateway', b, f);
  lm.claim([bd.id]);
  for (const s of [-1, 1]) for (const q of [-1, 1]) collideCircle(lm, f, s * xc, q * zc, 2.2);
  lm.entry({ key: 'gateway', name: 'Gateway of India', x: f.ox, z: f.oz, height: 26, radius: radiusOf(bd.pts, f.ox, f.oz) });
}
