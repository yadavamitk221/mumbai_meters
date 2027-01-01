import * as THREE from 'three';
import type { GameContext } from './types';
import { angleDiff, clamp, damp } from './geom';

export type CameraMode = 'chase' | 'hood' | 'top' | 'fixed';

/** Owns the camera. Follows ctx.player by default; can be pinned for screenshots and cutscenes. */
export class CameraRig {
  mode: CameraMode = 'chase';
  /** chase distance / height in metres */
  distance = 7.2;
  height = 2.9;
  private yaw = 0;
  private shakeAmt = 0;
  private fixedPos = new THREE.Vector3();
  private fixedTarget = new THREE.Vector3();
  private cur = new THREE.Vector3();
  private look = new THREE.Vector3();
  private inited = false;
  private baseFov = 58;

  constructor(private camera: THREE.PerspectiveCamera) {}

  /** Pin the camera at a position looking at a target (mode becomes 'fixed'). */
  setFixed(pos: THREE.Vector3, target: THREE.Vector3): void {
    this.mode = 'fixed';
    this.fixedPos.copy(pos); this.fixedTarget.copy(target);
    this.camera.position.copy(pos); this.camera.lookAt(target);
  }

  setMode(mode: CameraMode): void { this.mode = mode; this.inited = false; }

  /** Cycle through the driving views. */
  next(): void { this.setMode(this.mode === 'chase' ? 'hood' : this.mode === 'hood' ? 'top' : 'chase'); }

  /** Add a camera shake impulse, 0..1. */
  shake(amount: number): void { this.shakeAmt = Math.min(1, this.shakeAmt + amount); }

  update(dt: number, ctx: GameContext): void {
    const cam = this.camera, p = ctx.player;
    if (ctx.input.justPressed('KeyC') && this.mode !== 'fixed') this.next();
    if (this.mode === 'fixed') { cam.position.copy(this.fixedPos); cam.lookAt(this.fixedTarget); return; }

    if (!this.inited) { this.yaw = p.heading; }
    // the camera yaw lags behind the vehicle heading a little, which sells the turn
    this.yaw += angleDiff(p.heading, this.yaw) * damp(this.mode === 'hood' ? 30 : 4.5, dt);
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const speedK = clamp(Math.abs(p.speed) / 30, 0, 1);

    if (this.mode === 'hood') {
      this.cur.set(p.position.x + fx * 0.15, p.position.y + 1.32, p.position.z + fz * 0.15);
      this.look.set(p.position.x + fx * 20, p.position.y + 1.1, p.position.z + fz * 20);
      cam.position.copy(this.cur);
    } else if (this.mode === 'top') {
      this.cur.set(p.position.x - fx * 6, p.position.y + 42, p.position.z - fz * 6);
      this.look.set(p.position.x + fx * 6, p.position.y, p.position.z + fz * 6);
      cam.position.lerp(this.cur, this.inited ? damp(6, dt) : 1);
    } else {
      let dist = this.distance + speedK * 1.6;
      // keep buildings from getting between the camera and the taxi
      const wall = ctx.collision.raycast(p.position.x, p.position.z, -fx, -fz, dist + 0.6);
      if (wall < dist + 0.6) dist = Math.max(1.8, wall - 0.6);
      this.cur.set(p.position.x - fx * dist, p.position.y + this.height + speedK * 0.3, p.position.z - fz * dist);
      this.look.set(p.position.x + fx * 4, p.position.y + 1.25, p.position.z + fz * 4);
      cam.position.lerp(this.cur, this.inited ? damp(9, dt) : 1);
    }
    this.inited = true;
    cam.lookAt(this.look);
    if (this.shakeAmt > 0.001) {
      const s = this.shakeAmt * 0.18;
      cam.position.x += (Math.random() - 0.5) * s; cam.position.y += (Math.random() - 0.5) * s;
      cam.rotation.z += (Math.random() - 0.5) * s * 0.15;
      this.shakeAmt *= Math.exp(-6 * dt);
    }
    const fov = this.baseFov + speedK * 9;
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov += (fov - cam.fov) * damp(3, dt); cam.updateProjectionMatrix(); }
  }
}
