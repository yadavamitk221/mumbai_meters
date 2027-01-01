// Per-frame camera facts shared by everything that draws people: where the action is centred, what is in view,
// and which level of detail a spot gets.
import * as THREE from 'three';
import type { GameContext } from '../../core/types';
import { LOD_MID, LOD_NEAR } from './render';

const _d = new THREE.Vector3();

export class View {
  /** camera position */
  cx = 0; cy = 0; cz = 0;
  /** unit forward on the ground plane */
  fx = 0; fz = 1;
  private cosHalf = 0.5;
  /** cosine of a cone a good deal wider than the view (for things that are re-selected only now and then) */
  cosWide = 0.3;
  /** looking steeply down: everything round the camera is in view */
  wide = false;
  /** centre of the simulated bubble: the player, or where a fixed camera is looking */
  focusX = 0; focusZ = 0;
  /** squared draw distance */
  private far2 = 450 * 450;
  hour = 12;

  update(ctx: GameContext): void {
    const cam = ctx.camera;
    this.cx = cam.position.x; this.cy = cam.position.y; this.cz = cam.position.z;
    cam.getWorldDirection(_d);
    const hl = Math.hypot(_d.x, _d.z);
    this.wide = hl < 0.6;
    if (hl > 1e-4) { this.fx = _d.x / hl; this.fz = _d.z / hl; }
    const half = Math.atan(Math.tan((cam.fov * Math.PI) / 360) * cam.aspect) + 0.22;
    this.cosHalf = Math.cos(Math.min(half, 1.5));
    this.cosWide = Math.cos(Math.min(half + 0.3, 1.55));
    if (ctx.cameraRig.mode === 'fixed') {
      const t = _d.y < -0.03 ? Math.min(this.cy / -_d.y, 400) : 45 / Math.max(hl, 0.1);
      let gx = _d.x * t, gz = _d.z * t;
      const gl = Math.hypot(gx, gz);
      const lim = this.cy > 60 ? 400 : 110;
      if (gl > lim) { gx *= lim / gl; gz *= lim / gl; }
      this.focusX = this.cx + gx; this.focusZ = this.cz + gz;
    } else {
      this.focusX = ctx.player.position.x; this.focusZ = ctx.player.position.z;
    }
    this.hour = ctx.env.timeOfDay;
  }

  /** true when the spot is inside the camera's horizontal field of view (no occlusion test) */
  inView(x: number, z: number): boolean {
    if (this.wide) return true;
    const dx = x - this.cx, dz = z - this.cz;
    const d2 = dx * dx + dz * dz;
    if (d2 < 25) return true;
    const dot = dx * this.fx + dz * this.fz;
    return dot > 0 && dot * dot > d2 * this.cosHalf * this.cosHalf;
  }

  /** level of detail for a figure at (x, z): 0 near, 1 middle, 2 far, -1 = do not draw */
  /** scales the distances at which figures drop detail: under 1 where the crowd is packed (set by the crowd) */
  lodK = 1;

  lod(x: number, z: number): number {
    const dx = x - this.cx, dz = z - this.cz;
    const g2 = dx * dx + dz * dz;
    if (g2 > this.far2) return -1;
    if (!this.wide && g2 > 25) {
      const dot = dx * this.fx + dz * this.fz;
      if (dot <= 0 || dot * dot < g2 * this.cosHalf * this.cosHalf) return -1;
    }
    const d2 = g2 + this.cy * this.cy;
    const k2 = this.lodK * this.lodK;
    return d2 < LOD_NEAR * LOD_NEAR * k2 ? 0 : d2 < LOD_MID * LOD_MID * k2 ? 1 : 2;
  }
}

/** piecewise-linear curve through (hour, value) pairs; hours ascending from 0 to 24 */
export function curve(pts: number[], h: number): number {
  h = ((h % 24) + 24) % 24;
  for (let i = 2; i < pts.length; i += 2) {
    if (h <= pts[i]) {
      const t = (h - pts[i - 2]) / (pts[i] - pts[i - 2] || 1);
      return pts[i - 1] + (pts[i + 1] - pts[i - 1]) * t;
    }
  }
  return pts[pts.length - 1];
}
