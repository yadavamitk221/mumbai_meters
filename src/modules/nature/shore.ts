// Shoreline dressing: tetrapods piled against the Marine Drive sea wall, basalt rip-rap on the other open coasts,
// and moored boats (Gateway launches, Koli fishing boats) riding the swell.
import * as THREE from 'three';
import type { GameContext, Vec2 } from '../../core/types';
import { LAYERS } from '../../core/types';
import { canvasTexture, makeCanvas, rr, TileCloud, type Rng } from './common';
import type { ShoreField } from './sea';

// ---------------------------------------------------------------------------------------------- geometry

function tetrapodGeometry(sides: number): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const dirs = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]].map((d) => new THREE.Vector3(d[0], d[1], d[2]).normalize());
  const a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3(), p = new THREE.Vector3();
  const R0 = 0.31, R1 = 0.2, LEN = 0.82;
  dirs.forEach((d, li) => {
    a.crossVectors(d, Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
    b.crossVectors(d, a).normalize();
    const base = pos.length / 3;
    for (let ring = 0; ring < 2; ring++) {
      const r = ring ? R1 : R0, along = ring ? LEN : 0.02;
      for (let j = 0; j < sides; j++) {
        const ang = (j / sides) * 6.283 + li;
        n.copy(a).multiplyScalar(Math.cos(ang)).addScaledVector(b, Math.sin(ang));
        p.copy(d).multiplyScalar(along).addScaledVector(n, r);
        pos.push(p.x, p.y, p.z);
        n.addScaledVector(d, 0.14).normalize();
        nor.push(n.x, n.y, n.z);
        uv.push(j / sides + li * 0.25, ring);
      }
    }
    for (let j = 0; j < sides; j++) {
      const j1 = (j + 1) % sides;
      idx.push(base + j, base + j1, base + sides + j, base + j1, base + sides + j1, base + sides + j);
    }
    // flat end
    const cb = pos.length / 3;
    for (let j = 0; j < sides; j++) {
      const ang = (j / sides) * 6.283 + li;
      n.copy(a).multiplyScalar(Math.cos(ang)).addScaledVector(b, Math.sin(ang));
      p.copy(d).multiplyScalar(LEN).addScaledVector(n, R1);
      pos.push(p.x, p.y, p.z); nor.push(d.x, d.y, d.z); uv.push(0.5 + Math.cos(ang) * 0.2, 0.5 + Math.sin(ang) * 0.2);
    }
    for (let j = 1; j < sides - 1; j++) idx.push(cb, cb + j, cb + j + 1);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

function rockGeometry(rng: Rng): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 0);
  // jitter shared corners consistently
  const pos = g.attributes.position, seen = new Map<string, [number, number, number]>();
  for (let i = 0; i < pos.count; i++) {
    const k = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    let o = seen.get(k);
    if (!o) { const s = rr(rng, 0.72, 1.18); o = [pos.getX(i) * s, pos.getY(i) * s * 0.78, pos.getZ(i) * s]; seen.set(k, o); }
    pos.setXYZ(i, o[0], o[1], o[2]);
  }
  g.computeVertexNormals();
  return g;
}

function concreteTexture(rng: Rng): THREE.CanvasTexture {
  const S = 256;
  const [cv, g] = makeCanvas(S, S, true);
  g.fillStyle = '#b4b0a6'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 260; i++) {
    const l = rr(rng, 120, 215);
    g.fillStyle = `rgba(${l},${l * 0.98},${l * 0.93},0.16)`;
    const x = rng() * S, y = rng() * S, r = rr(rng, 5, 34);
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { g.beginPath(); g.ellipse(x + ox, y + oy, r, r * rr(rng, 0.5, 1), rng() * 3, 0, 6.283); g.fill(); }
  }
  const id = g.getImageData(0, 0, S, S), d = id.data;
  for (let i = 0; i < d.length; i += 4) { const n = (rng() - 0.5) * 34; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(id, 0, 0);
  for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(30,30,26,${rr(rng, 0.15, 0.4)})`; g.fillRect(rng() * S, rng() * S, rr(rng, 1, 3), rr(rng, 1, 3)); }
  return canvasTexture(cv, { repeat: true });
}

/** Far stand-in for the piles: top half = tetrapod heap, bottom half = basalt rubble. Tiles along u. */
function heapTexture(rng: Rng): THREE.CanvasTexture {
  const W = 512, H = 512, HH = H / 2;
  const [cv, g] = makeCanvas(W, H);
  g.fillStyle = '#14170f'; g.fillRect(0, 0, W, H);
  // tetrapods: three-armed blobs, lit from above-left
  for (let i = 0; i < 300; i++) {
    const x = rng() * W, y = 8 + rng() * (HH - 16), s = rr(rng, 15, 24), rot = rng() * 6.283;
    const depth = y / HH; // 0 = against the wall (top, dry), 1 = at the water (wet, dark, green)
    const l = rr(rng, 120, 182) * (1 - depth * 0.5);
    for (const ox of [-W, 0, W]) {
      g.save(); g.translate(x + ox, y); g.rotate(rot);
      for (let k = 0; k < 3; k++) {
        g.rotate(2.094);
        const gr = g.createLinearGradient(0, -s * 0.3, 0, s * 0.3);
        gr.addColorStop(0, `rgb(${l + 22},${l + 20},${l + 10})`); gr.addColorStop(1, `rgb(${l * 0.55},${l * 0.6},${l * 0.5})`);
        g.fillStyle = gr;
        g.beginPath(); g.moveTo(0, -s * 0.3); g.lineTo(s, -s * 0.2); g.lineTo(s, s * 0.2); g.lineTo(0, s * 0.3); g.closePath(); g.fill();
      }
      g.fillStyle = `rgb(${l + 10},${l + 10},${l})`; g.beginPath(); g.arc(0, 0, s * 0.3, 0, 6.283); g.fill();
      g.restore();
    }
  }
  const wet = g.createLinearGradient(0, HH * 0.55, 0, HH);
  wet.addColorStop(0, 'rgba(20,30,16,0)'); wet.addColorStop(1, 'rgba(14,24,14,0.75)');
  g.fillStyle = wet; g.fillRect(0, 0, W, HH);
  // basalt rubble
  g.save(); g.beginPath(); g.rect(0, HH, W, HH); g.clip();
  for (let i = 0; i < 520; i++) {
    const x = rng() * W, y = HH + rng() * HH, r = rr(rng, 7, 22), l = rr(rng, 38, 92) * (1 - ((y - HH) / HH) * 0.45);
    for (const ox of [-W, 0, W]) {
      const gr = g.createLinearGradient(x + ox, y - r, x + ox, y + r);
      gr.addColorStop(0, `rgb(${l + 26},${l + 24},${l + 18})`); gr.addColorStop(1, `rgb(${l * 0.5},${l * 0.52},${l * 0.48})`);
      g.fillStyle = gr;
      g.beginPath();
      const nn = 6 + Math.floor(rng() * 3), ph = rng() * 6;
      for (let k = 0; k < nn; k++) { const a = ph + (k / nn) * 6.283, rad = r * rr(rng, 0.7, 1.1); const px = x + ox + Math.cos(a) * rad, py = y + Math.sin(a) * rad * 0.8; if (k) g.lineTo(px, py); else g.moveTo(px, py); }
      g.closePath(); g.fill();
    }
  }
  g.restore();
  const t = canvasTexture(cv, { aniso: 8 });
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// ---------------------------------------------------------------------------------------------- tetrapods & rocks

export interface Shore { cloud: TileCloud; boats: Boats | null }

export function buildShore(ctx: GameContext, shore: ShoreField, rng: Rng): Shore {
  const city = ctx.city, q = ctx.quality, low = q === 'low';
  const concrete = concreteTexture(rng);
  const cloud = new TileCloud(48);
  const tetraMat = new THREE.MeshStandardMaterial({ map: concrete, roughness: 0.93, metalness: 0 });
  const rockMat = new THREE.MeshStandardMaterial({ map: concrete, roughness: 0.88, metalness: 0, flatShading: true });
  const N0 = low ? 40 : q === 'medium' ? 58 : 70, N1 = low ? 150 : q === 'medium' ? 220 : 270;
  const gTetra = cloud.group([
    { geometry: tetrapodGeometry(5), material: tetraMat, minDist: 0, maxDist: N0, colors: true, castShadow: true, receiveShadow: true },
    { geometry: tetrapodGeometry(3), material: tetraMat, minDist: N0, maxDist: N1, colors: true, receiveShadow: true },
  ]);
  const gRock = cloud.group([{ geometry: rockGeometry(rng), material: rockMat, minDist: 0, maxDist: low ? 150 : 280, colors: true, castShadow: false, receiveShadow: true }]);

  const m4 = new THREE.Matrix4(), quat = new THREE.Quaternion(), eul = new THREE.Euler(), pos = new THREE.Vector3(), scl = new THREE.Vector3(), col = new THREE.Color();
  // strips (far stand-ins, also fill the gaps between the instances)
  const sp: number[] = [], sn: number[] = [], suv: number[] = [], si: number[] = [];
  const stripRow = (x: number, z: number, nx: number, nz: number, w: number, y0: number, y1: number, u: number, v0: number, v1: number, first: boolean) => {
    const b = sp.length / 3;
    sp.push(x, y0, z, x + nx * w, y1, z + nz * w);
    const sl = Math.hypot(w, y0 - y1), ny = w / sl, nh = (y0 - y1) / sl;
    sn.push(nx * nh, ny, nz * nh, nx * nh, ny, nz * nh);
    suv.push(u, v0, u, v1);
    if (!first) si.push(b - 2, b - 1, b, b - 1, b + 1, b);
  };

  // --- tetrapods along the Marine Drive sea wall
  {
    const sw = city.seaWall;
    const BAND = 8.5;
    let along = 0, next = 0, first = true;
    const step = low ? 2.9 : 2.1;
    for (let i = 0; i < sw.length; i++) {
      const a = sw[Math.max(0, i - 1)], b = sw[Math.min(sw.length - 1, i + 1)], p = sw[i];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const dx = (b[0] - a[0]) / l, dz = (b[1] - a[1]) / l;
      let nx = -dz, nz = dx; // right of travel = the sea
      if (city.isLandExact(p[0] + nx * 4, p[1] + nz * 4)) { nx = -nx; nz = -nz; }
      if (i > 0) along += Math.hypot(p[0] - sw[i - 1][0], p[1] - sw[i - 1][1]);
      // a break in the wall line (it was clipped): restart the strip
      const gap = i > 0 && Math.hypot(p[0] - sw[i - 1][0], p[1] - sw[i - 1][1]) > 12;
      if (gap) first = true;
      stripRow(p[0] + nx * 0.2, p[1] + nz * 0.2, nx, nz, BAND + 1.5, -0.5, -2.6, along / 9, 0.985, 0.515, first);
      first = false;
      while (next <= along) {
        const back = along - next; // metres behind this sample
        const bx = p[0] - dx * back, bz = p[1] - dz * back;
        for (let row = 0; row < 5; row++) {
          const off = 0.9 + row * 1.75 + rr(rng, -0.5, 0.5);
          const layers = row < 2 ? 2 : 1;
          for (let ly = 0; ly < layers; ly++) {
            if (ly === 1 && rng() < 0.45) continue;
            const x = bx + nx * off + rr(rng, -0.6, 0.6) * dx, z = bz + nz * off + rr(rng, -0.6, 0.6) * dz;
            if (city.isLandExact(x, z)) continue;
            const s = rr(rng, 1.25, 1.65);
            const y = -0.78 - off * 0.165 + ly * 0.8 + rr(rng, -0.18, 0.18);
            eul.set(rng() * 6.283, rng() * 6.283, rng() * 6.283);
            m4.compose(pos.set(x, y, z), quat.setFromEuler(eul), scl.set(s, s, s));
            // weathered concrete: lighter and dry up top, dark and green at the tide line
            const wetK = Math.min(1, Math.max(0, (-y - 0.9) / 0.9));
            const l0 = rr(rng, 0.78, 1.0) * (1 - wetK * 0.5);
            col.setRGB(l0, l0 * (1 + wetK * 0.06), l0 * (0.94 - wetK * 0.12));
            cloud.add(gTetra, m4, col);
          }
        }
        next += step * rr(rng, 0.85, 1.15);
      }
    }
  }

  // --- basalt rocks on the other open shores
  {
    const nearWall = new Set<number>();
    for (const p of city.seaWall) nearWall.add(Math.round(p[0] / 12) * 4096 + Math.round(p[1] / 12));
    const isWall = (x: number, z: number) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (nearWall.has((Math.round(x / 12) + i) * 4096 + Math.round(z / 12) + j)) return true; return false; };
    const chains: { pts: Vec2[]; keep: (p: Vec2) => boolean }[] = [
      { pts: city.data.coast[0] || [], keep: (p) => !isWall(p[0], p[1]) },
      { pts: city.data.coast[1] || [], keep: (p) => p[1] > 1060 },
    ];
    const BAND = 4.6;
    let along = 0;
    for (const ch of chains) {
      let first = true, next = along;
      for (let i = 1; i < ch.pts.length; i++) {
        const a = ch.pts[i - 1], b = ch.pts[i];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (l < 0.5) continue;
        const ok = ch.keep(a) && ch.keep(b) && city.inBounds((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, -60);
        const dx = (b[0] - a[0]) / l, dz = (b[1] - a[1]) / l;
        let nx = -dz, nz = dx;
        if (city.isLandExact((a[0] + b[0]) / 2 + nx * 2.5, (a[1] + b[1]) / 2 + nz * 2.5)) { nx = -nx; nz = -nz; }
        // a real shore has open water in front of it (skips the artificial closing segments of the chain)
        const open = shore.seaDist((a[0] + b[0]) / 2 + nx * 6, (a[1] + b[1]) / 2 + nz * 6) > 2 && city.isLandExact((a[0] + b[0]) / 2 - nx * 3, (a[1] + b[1]) / 2 - nz * 3);
        if (!ok || !open) { first = true; along += l; next = along; continue; }
        const segs = Math.max(1, Math.ceil(l / 10));
        for (let k = first ? 0 : 1; k <= segs; k++) {
          const t = k / segs;
          stripRow(a[0] + (b[0] - a[0]) * t + nx * 0.1, a[1] + (b[1] - a[1]) * t + nz * 0.1, nx, nz, BAND + 1, -0.35, -2.5, (along + l * t) / 8, 0.485, 0.015, first && k === 0);
        }
        first = false;
        while (next <= along + l) {
          const d = next - along;
          for (let row = 0; row < 3; row++) {
            if (row === 2 && rng() < 0.5) continue;
            const off = 0.5 + row * 1.5 + rr(rng, -0.4, 0.5);
            const x = a[0] + dx * d + nx * off + rr(rng, -0.5, 0.5) * dx, z = a[1] + dz * d + nz * off + rr(rng, -0.5, 0.5) * dz;
            if (city.isLandExact(x, z)) continue;
            const s = rr(rng, 0.7, 1.55) * (row === 0 ? 1.1 : 1);
            eul.set(rng() * 6.283, rng() * 6.283, rng() * 6.283);
            const y = -0.75 - off * 0.27 + rr(rng, -0.15, 0.2);
            m4.compose(pos.set(x, y, z), quat.setFromEuler(eul), scl.set(s * rr(rng, 0.9, 1.4), s * rr(rng, 0.6, 0.9), s * rr(rng, 0.9, 1.3)));
            const wetK = Math.min(1, Math.max(0, (-y - 1.0) / 0.8));
            const l0 = rr(rng, 0.2, 0.42) * (1 - wetK * 0.45);
            col.setRGB(l0 * 1.04, l0 * (1 + wetK * 0.08), l0 * 0.95);
            cloud.add(gRock, m4, col);
          }
          next += (low ? 2.2 : 1.45) * rr(rng, 0.8, 1.25);
        }
        along += l;
      }
    }
  }

  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  sg.setAttribute('normal', new THREE.Float32BufferAttribute(sn, 3));
  sg.setAttribute('uv', new THREE.Float32BufferAttribute(suv, 2));
  sg.setIndex(si);
  const strip = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ map: heapTexture(rng), roughness: 0.95, metalness: 0, side: THREE.DoubleSide }));
  strip.receiveShadow = true;
  strip.name = 'nature-shore-strip';
  ctx.scene.add(strip);
  for (const mesh of cloud.build()) { mesh.name = 'nature-shore'; ctx.scene.add(mesh); }

  let boats: Boats | null = null;
  try { boats = new Boats(ctx, shore, rng); } catch (err) { console.warn('[nature] boats failed', err); }
  return { cloud, boats };
}

// ---------------------------------------------------------------------------------------------- boats

class MeshBuilder {
  pos: number[] = []; nor: number[] = []; col: number[] = []; mask: number[] = []; idx: number[] = [];
  quad(a: number[], b: number[], c: number[], d: number[], color: number[], mask = 0) {
    // a-b-c-d counter-clockwise seen from outside
    const base = this.pos.length / 3;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (const p of [a, b, c, d]) { this.pos.push(p[0], p[1], p[2]); this.nor.push(nx, ny, nz); this.col.push(color[0], color[1], color[2]); this.mask.push(mask); }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: number[], mask = 0, top = true) {
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, mask);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color, mask);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color, mask);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color, mask);
    if (top) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], color, mask);
  }
  /** Hull lofted through stations along z (stern -> bow). Returns the deck outline for reuse. */
  hull(len: number, beam: number, free: number, draft: number, bowRise: number, sternRise: number, fullness: number, hullCol: number[], bandCol: number[], bandMask: number, bottomCol: number[]) {
    const ST = 9;
    const st: { z: number; b: number; top: number }[] = [];
    for (let i = 0; i <= ST; i++) {
      const t = i / ST;
      const z = (t - 0.5) * len;
      // half beam: full amidships, pinched to the stem, a little narrower at the transom
      const bow = Math.pow(Math.max(0, 1 - Math.pow(Math.max(0, (t - 0.45) / 0.55), fullness)), 0.75);
      const stern = 0.72 + 0.28 * Math.min(1, t / 0.3);
      st.push({ z, b: (beam / 2) * Math.min(bow, 1) * stern, top: free + bowRise * Math.pow(Math.max(0, (t - 0.45) / 0.55), 2.2) + sternRise * Math.pow(Math.max(0, (0.3 - t) / 0.3), 2) });
    }
    for (let i = 0; i < ST; i++) {
      const a = st[i], b = st[i + 1];
      for (const s of [1, -1]) {
        const band = 0.32;
        const A = [s * a.b, a.top, a.z], B = [s * b.b, b.top, b.z];
        const A1 = [s * a.b * 0.97, a.top - band, a.z], B1 = [s * b.b * 0.97, b.top - band, b.z];
        const A2 = [s * a.b * 0.8, -draft * 0.35, a.z], B2 = [s * b.b * 0.8, -draft * 0.35, b.z];
        const A3 = [0, -draft, a.z], B3 = [0, -draft, b.z];
        if (s > 0) { this.quad(A1, B1, B, A, bandCol, bandMask); this.quad(A2, B2, B1, A1, hullCol, 0); this.quad(A3, B3, B2, A2, bottomCol, 0); }
        else { this.quad(B1, A1, A, B, bandCol, bandMask); this.quad(B2, A2, A1, B1, hullCol, 0); this.quad(B3, A3, A2, B2, bottomCol, 0); }
      }
      // deck a little below the gunwale
      const dk = 0.22;
      this.quad([-a.b * 0.96, a.top - dk, a.z], [a.b * 0.96, a.top - dk, a.z], [b.b * 0.96, b.top - dk, b.z], [-b.b * 0.96, b.top - dk, b.z], [0.42, 0.33, 0.24], 0);
      // inside of the bulwark
      for (const s of [1, -1]) {
        const P = [s * a.b * 0.96, a.top - dk, a.z], Q = [s * b.b * 0.96, b.top - dk, b.z], P1 = [s * a.b, a.top, a.z], Q1 = [s * b.b, b.top, b.z];
        if (s > 0) this.quad(Q, P, P1, Q1, [0.5, 0.42, 0.3], 0); else this.quad(P, Q, Q1, P1, [0.5, 0.42, 0.3], 0);
      }
    }
    // transom
    const t0 = st[0];
    this.quad([t0.b, t0.top, t0.z], [-t0.b, t0.top, t0.z], [-t0.b * 0.8, -draft * 0.35, t0.z], [t0.b * 0.8, -draft * 0.35, t0.z], hullCol, 0);
    this.quad([t0.b * 0.8, -draft * 0.35, t0.z], [-t0.b * 0.8, -draft * 0.35, t0.z], [0, -draft, t0.z], [0, -draft, t0.z], bottomCol, 0);
    return st;
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aMask', new THREE.Float32BufferAttribute(this.mask, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

/** Gateway-of-India style wooden passenger launch: white hull, open lower saloon, upper deck under an awning. */
function launchGeometry(): THREE.BufferGeometry {
  const m = new MeshBuilder();
  const L = 17, B = 5;
  const white = [0.78, 0.77, 0.72], paint = [0.9, 0.9, 0.9], wood = [0.36, 0.25, 0.16], dark = [0.09, 0.1, 0.11];
  const st = m.hull(L, B, 1.25, 0.9, 1.1, 0.25, 2.2, white, paint, 1, [0.2, 0.09, 0.07]);
  const deckY = 1.05;
  const z0 = -L * 0.42, z1 = L * 0.2, hw = B * 0.43;
  // posts and the upper deck
  const H1 = 2.15;
  for (let i = 0; i <= 6; i++) {
    const z = z0 + ((z1 - z0) * i) / 6;
    for (const s of [-1, 1]) m.box(s * hw - 0.06, deckY, z - 0.06, s * hw + 0.06, deckY + H1, z + 0.06, white);
  }
  // waist-high side boards along the saloon, painted
  for (const s of [-1, 1]) m.box(s * hw - 0.04, deckY, z0, s * hw + 0.04, deckY + 0.85, z1, paint, 1, true);
  m.box(-hw - 0.25, deckY + H1, z0 - 0.3, hw + 0.25, deckY + H1 + 0.12, z1 + 0.5, white);
  // benches
  for (let i = 0; i < 5; i++) { const z = z0 + 0.9 + i * ((z1 - z0 - 1.5) / 4); m.box(-hw + 0.3, deckY, z - 0.2, hw - 0.3, deckY + 0.42, z + 0.2, wood); }
  // wheelhouse forward on the upper deck
  const uy = deckY + H1 + 0.12;
  m.box(-1.15, uy, z1 - 2.2, 1.15, uy + 1.9, z1 + 0.2, white);
  m.box(-1.0, uy + 0.95, z1 + 0.2, 1.0, uy + 1.6, z1 + 0.23, dark, 0, false);
  for (const s of [-1, 1]) m.box(s * 1.16 - 0.015, uy + 0.95, z1 - 1.9, s * 1.16 + 0.015, uy + 1.6, z1 - 0.1, dark, 0, false);
  // upper deck rail and awning
  const az0 = z0 - 0.2, az1 = z1 - 2.4;
  for (let i = 0; i <= 5; i++) {
    const z = az0 + ((az1 - az0) * i) / 5;
    for (const s of [-1, 1]) m.box(s * (hw + 0.1) - 0.04, uy, z - 0.04, s * (hw + 0.1) + 0.04, uy + 1.95, z + 0.04, white);
  }
  for (const s of [-1, 1]) m.box(s * (hw + 0.1) - 0.03, uy + 0.85, az0, s * (hw + 0.1) + 0.03, uy + 0.93, az1, white);
  m.box(-hw - 0.35, uy + 1.95, az0 - 0.3, hw + 0.35, uy + 2.03, az1 + 0.3, paint, 1);
  // funnel / mast with a light, fenders (old tyres) along the sides
  m.box(-0.07, uy + 1.9, z1 - 1.1, 0.07, uy + 3.6, z1 - 0.96, white);
  for (let i = 0; i < 5; i++) { const z = z0 + 1 + i * 2.6; for (const s of [-1, 1]) m.box(s * (B / 2 - 0.02) - 0.12, 0.25, z - 0.35, s * (B / 2 - 0.02) + 0.12, 0.95, z + 0.35, dark); }
  void st;
  return m.build();
}

/** Koli fishing boat: high prow, bright paint band, small wheelhouse aft, mast with flags. */
function fishingGeometry(): THREE.BufferGeometry {
  const m = new MeshBuilder();
  const L = 10.5, B = 3;
  const hullC = [0.2, 0.26, 0.3], paint = [0.92, 0.92, 0.92], wood = [0.4, 0.29, 0.18];
  m.hull(L, B, 0.95, 0.75, 1.55, 0.35, 1.7, hullC, paint, 1, [0.2, 0.08, 0.06]);
  const deckY = 0.75;
  // wheelhouse aft
  m.box(-0.85, deckY, -L * 0.36, 0.85, deckY + 1.75, -L * 0.14, paint, 1);
  m.box(-0.95, deckY + 1.75, -L * 0.38, 0.95, deckY + 1.83, -L * 0.12, [0.7, 0.68, 0.62]);
  m.box(-0.7, deckY + 0.95, -L * 0.14, 0.7, deckY + 1.5, -L * 0.135, [0.08, 0.09, 0.1], 0, false);
  // hold cover, net heap, crates
  m.box(-0.9, deckY, -0.4, 0.9, deckY + 0.35, 1.7, wood);
  m.box(-0.6, deckY + 0.35, 0.0, 0.5, deckY + 0.7, 1.1, [0.13, 0.25, 0.27]);
  m.box(0.3, deckY, 2.1, 0.9, deckY + 0.45, 2.7, [0.18, 0.3, 0.5]);
  // mast and flags
  m.box(-0.05, deckY, 1.95, 0.05, deckY + 4.6, 2.05, wood);
  const flag = (y: number, c: number[]) => { m.quad([0.05, y, 2.0], [0.05, y + 0.55, 2.0], [0.95, y + 0.32, 2.0], [0.95, y + 0.3, 2.0], c, 0); m.quad([0.05, y + 0.55, 2.0], [0.05, y, 2.0], [0.95, y + 0.3, 2.0], [0.95, y + 0.32, 2.0], c, 0); };
  flag(deckY + 3.95, [0.9, 0.42, 0.06]); flag(deckY + 3.3, [0.75, 0.1, 0.1]); flag(deckY + 2.7, [0.1, 0.4, 0.2]);
  // prow post
  m.box(-0.06, 2.1, L * 0.5 - 0.35, 0.06, 2.95, L * 0.5 - 0.2, paint, 1);
  return m.build();
}

interface Boat { x: number; z: number; h: number; type: number; phase: number; len: number; color: [number, number, number] }

export class Boats {
  private meshes: THREE.InstancedMesh[] = [];
  private boats: Boat[][] = [[], []];
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private p = new THREE.Vector3();
  private s = new THREE.Vector3(1, 1, 1);
  private frustum = new THREE.Frustum();
  private pm = new THREE.Matrix4();
  private sphere = new THREE.Sphere();
  list: Boat[] = [];

  constructor(ctx: GameContext, shore: ShoreField, rng: Rng) {
    const city = ctx.city;
    const all: Boat[] = [];
    const place = (x0: number, z0: number, x1: number, z1: number, n: number, type: number, heading: number, minSea: number, maxSea: number) => {
      const len = type === 0 ? 17 : 10.5;
      for (let i = 0, tries = 0; i < n && tries < n * 40; tries++) {
        const x = rr(rng, x0, x1), z = rr(rng, z0, z1);
        if (city.isLandExact(x, z)) continue;
        const d = shore.seaDist(x, z);
        if (d < minSea || d > maxSea) continue;
        if (all.some((b) => Math.hypot(b.x - x, b.z - z) < (b.len + len) * 0.62)) continue;
        const b: Boat = { x, z, h: heading + rr(rng, -0.45, 0.45) + (rng() < 0.2 ? Math.PI : 0), type, phase: rng() * 6.283, len, color: [1, 1, 1] };
        all.push(b); this.boats[type].push(b); i++;
      }
    };
    const low = ctx.quality === 'low';
    // harbour east of the Gateway of India: the launches, and fishing boats among them
    place(715, 850, 900, 1050, low ? 6 : 10, 0, 0.5, 14, 120);
    place(700, 840, 930, 1080, low ? 7 : 14, 1, 0.7, 10, 127);
    // Back Bay off the fishing village at Cuffe Parade, and the inlet south of Nariman Point
    place(-640, 900, -330, 1330, low ? 12 : 24, 1, 2.2, 12, 110);
    place(-900, 1430, -640, 1700, low ? 4 : 9, 1, 2.6, 12, 90);
    // off Colaba's east shore (Sassoon Dock)
    place(330, 1350, 640, 1760, low ? 6 : 12, 1, 0.3, 12, 100);
    place(520, 1050, 690, 1330, low ? 2 : 5, 1, 0.2, 12, 80);
    // a few launches under way further out
    place(820, 620, 1040, 1300, 3, 0, 0.1, 60, 127);
    this.list = all;

    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0, side: THREE.DoubleSide });
    mat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aMask;')
        .replace('#include <color_vertex>', '#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\n vColor.rgb = color.rgb * mix(vec3(1.0), instanceColor.rgb, aMask);\n#endif');
    };
    mat.customProgramCacheKey = () => 'nat-boat';
    const geos = [launchGeometry(), fishingGeometry()];
    const launchPaint = [0x2d5f9e, 0x2d5f9e, 0xa8332a, 0x2f7d5a, 0xd8d4c8, 0x3c6fae];
    const fishPaint = [0x2f6fb0, 0xd9812a, 0x2c8a57, 0xc23b2e, 0xe0c23a, 0x3aa0a8, 0x7a3fa0, 0xdedad0];
    const c = new THREE.Color();
    geos.forEach((g, t) => {
      const list = this.boats[t];
      const mesh = new THREE.InstancedMesh(g, mat, Math.max(1, list.length));
      mesh.count = list.length;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      list.forEach((b, i) => { const pal = t === 0 ? launchPaint : fishPaint; c.setHex(pal[Math.floor(rng() * pal.length)]); c.multiplyScalar(rr(rng, 0.7, 1)); mesh.setColorAt(i, c); b.color = [c.r, c.g, c.b]; });
      mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.name = 'nature-boats';
      mesh.visible = list.length > 0;
      ctx.scene.add(mesh);
      this.meshes.push(mesh);
    });
    this.update(0, 1);
  }

  update(time: number, chop: number, camera?: THREE.PerspectiveCamera) {
    if (camera) { this.pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); this.frustum.setFromProjectionMatrix(this.pm); }
    for (let t = 0; t < 2; t++) {
      const list = this.boats[t], mesh = this.meshes[t];
      if (!list.length) continue;
      const k = t === 0 ? 0.6 : 1;
      let n = 0;
      const cols = mesh.instanceColor!.array as Float32Array;
      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        if (camera) {
          this.sphere.center.set(b.x, 0, b.z); this.sphere.radius = b.len;
          if (camera.position.distanceToSquared(this.sphere.center) > 1500 * 1500 || !this.frustum.intersectsSphere(this.sphere)) continue;
        }
        const ph = b.phase + b.x * 0.05 + b.z * 0.04;
        const heave = (Math.sin(time * 0.9 + ph) * 0.07 + Math.sin(time * 1.43 + ph * 1.7) * 0.04) * chop * k;
        this.e.set(Math.sin(time * 0.8 + ph * 1.3) * 0.022 * chop * k, b.h + Math.sin(time * 0.11 + ph) * 0.06, Math.sin(time * 1.1 + ph) * 0.045 * chop * k);
        this.q.setFromEuler(this.e);
        this.p.set(b.x + Math.sin(time * 0.13 + ph) * 0.5, LAYERS.sea + heave + 0.03, b.z + Math.cos(time * 0.1 + ph) * 0.5);
        mesh.setMatrixAt(n, this.m4.compose(this.p, this.q, this.s));
        cols[n * 3] = b.color[0]; cols[n * 3 + 1] = b.color[1]; cols[n * 3 + 2] = b.color[2];
        n++;
      }
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }
  }
}
