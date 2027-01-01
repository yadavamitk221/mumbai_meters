import type { GameContext, Vec2 } from '../../core/types';

const S = 0.4; // base map pixels per metre

export interface Marker { x: number; z: number; color: string; pulse?: boolean }

export function createMinimap(canvas: HTMLCanvasElement, ctx: GameContext) {
  const { city } = ctx;
  const W = Math.ceil(city.halfX * 2 * S), H = Math.ceil(city.halfZ * 2 * S);
  const base = document.createElement('canvas');
  base.width = W; base.height = H;
  const b = base.getContext('2d')!;
  const X = (x: number) => (x + city.halfX) * S, Z = (z: number) => (z + city.halfZ) * S;
  const ring = (pts: Vec2[]) => { b.beginPath(); pts.forEach((p, i) => (i ? b.lineTo(X(p[0]), Z(p[1])) : b.moveTo(X(p[0]), Z(p[1])))); b.closePath(); };
  b.fillStyle = '#20485e'; b.fillRect(0, 0, W, H);
  b.fillStyle = '#2b2d33'; ring(city.data.land); b.fill();
  for (const a of city.areas) {
    if (a.kind === 'railway' || a.kind === 'water') continue;
    b.fillStyle = a.kind === 'maidan' ? '#4a5a36' : '#35603a'; ring(a.pts); b.fill();
  }
  b.fillStyle = '#3d3f47';
  for (const bl of city.buildings) { ring(bl.pts); b.fill(); }
  b.lineCap = 'round'; b.lineJoin = 'round';
  for (const pass of [0, 1]) for (const e of city.edges) {
    const major = e.kind === 'primary' || e.kind === 'secondary' || e.kind === 'trunk';
    if ((pass === 1) !== major) continue;
    b.strokeStyle = major ? '#d8d2c0' : '#8d8a80';
    b.lineWidth = Math.max(1.2, e.width * S * (major ? 1 : 0.8));
    b.beginPath();
    e.pts.forEach((p, i) => (i ? b.lineTo(X(p[0]), Z(p[1])) : b.moveTo(X(p[0]), Z(p[1]))));
    b.stroke();
  }
  b.fillStyle = '#e8695a';
  for (const bl of city.buildings) if (bl.landmark) { ring(bl.pts); b.fill(); }

  const g = canvas.getContext('2d')!;
  const size = canvas.width, zoom = 1.5;

  return {
    draw(route: Vec2[] | null, markers: Marker[], time: number) {
      const p = ctx.player;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = '#20485e'; g.fillRect(0, 0, size, size);
      g.translate(size / 2, size * 0.62);
      g.rotate(p.heading - Math.PI);
      g.scale(zoom, zoom);
      g.translate(-X(p.position.x), -Z(p.position.z));
      g.drawImage(base, 0, 0);
      if (route && route.length > 1) {
        g.strokeStyle = '#37c2ff'; g.lineWidth = 3.2; g.lineCap = 'round'; g.lineJoin = 'round';
        g.beginPath();
        route.forEach((q, i) => (i ? g.lineTo(X(q[0]), Z(q[1])) : g.moveTo(X(q[0]), Z(q[1]))));
        g.stroke();
      }
      const reach = (size / 2 / zoom) * 0.93;
      for (const m of markers) {
        let mx = X(m.x), mz = Z(m.z);
        const dx = mx - X(p.position.x), dz = mz - Z(p.position.z), d = Math.hypot(dx, dz);
        if (d > reach) { mx = X(p.position.x) + (dx / d) * reach; mz = Z(p.position.z) + (dz / d) * reach; } // clamp to the rim
        const r = 6 + (m.pulse ? Math.sin(time * 5) * 1.5 : 0);
        g.fillStyle = m.color; g.strokeStyle = '#000'; g.lineWidth = 1;
        g.beginPath(); g.arc(mx, mz, r, 0, Math.PI * 2); g.fill(); g.stroke();
      }
      g.setTransform(1, 0, 0, 1, size / 2, size * 0.62);
      g.fillStyle = '#f4c20d'; g.strokeStyle = '#000'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(0, -20); g.lineTo(14, 15); g.lineTo(0, 8); g.lineTo(-14, 15); g.closePath(); g.fill(); g.stroke();
    },
  };
}
