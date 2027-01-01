// Lettered signs for landmarks (station name boards, cinema marquee, cafe fascia). All signs share one canvas atlas
// and one mesh (one draw call). Lettering is generic / fictional: no real logos.
import * as THREE from 'three';
import type { Frame } from './kit';

export interface SignStyle {
  fg?: string; bg?: string;
  /** css font family + weight, e.g. 'bold sans-serif' (size is automatic) */
  font?: string;
  /** glows at night (back-lit / neon) 0..1 */
  glow?: number;
  /** thin border colour */
  border?: string;
  /** extra letter spacing in em */
  spacing?: number;
}
interface SignReq { f: Frame | null; x: number; y: number; z: number; ry: number; w: number; h: number; text: string; style: SignStyle }

export class Signs {
  private reqs: SignReq[] = [];
  mesh: THREE.Mesh | null = null;
  private mat: THREE.MeshStandardMaterial | null = null;

  /** A w x h board centred at (x, y, z) in the frame's local coordinates, facing local +Z turned by ry. */
  add(f: Frame | null, x: number, y: number, z: number, ry: number, w: number, h: number, text: string, style: SignStyle = {}): void {
    this.reqs.push({ f, x, y, z, ry, w, h, text, style });
  }

  build(scene: THREE.Object3D): void {
    if (!this.reqs.length) return;
    const W = 2048, H = 1024, ppm = 40;
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    const pos: number[] = [], uv: number[] = [], nor: number[] = [], glow: number[] = [], idx: number[] = [];
    let cx = 2, cy = 2, rowH = 0;
    const m = new THREE.Matrix4(), v = new THREE.Vector3(), n = new THREE.Vector3();
    for (const r of this.reqs) {
      let pw = Math.min(1000, Math.ceil(r.w * ppm)), ph = Math.min(256, Math.ceil(r.h * ppm));
      const k = Math.min(1, 1000 / (r.w * ppm), 256 / (r.h * ppm));
      pw = Math.max(16, Math.ceil(r.w * ppm * k)); ph = Math.max(12, Math.ceil(r.h * ppm * k));
      if (cx + pw + 2 > W) { cx = 2; cy += rowH + 4; rowH = 0; }
      if (cy + ph + 2 > H) break;
      rowH = Math.max(rowH, ph);
      const s = r.style;
      g.fillStyle = s.bg ?? '#1d2b3a'; g.fillRect(cx, cy, pw, ph);
      if (s.border) { g.strokeStyle = s.border; g.lineWidth = Math.max(2, ph * 0.06); g.strokeRect(cx + g.lineWidth / 2, cy + g.lineWidth / 2, pw - g.lineWidth, ph - g.lineWidth); }
      g.fillStyle = s.fg ?? '#f2efe6';
      let size = ph * 0.62;
      const font = s.font ?? 'bold sans-serif';
      g.font = `${font.includes('px') ? font : font.replace(/(serif|sans-serif|monospace)$/, `${size}px $1`)}`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      const spaced = s.spacing ? r.text.split('').join(String.fromCharCode(8202).repeat(Math.round(s.spacing * 6))) : r.text;
      const tw = g.measureText(spaced).width;
      if (tw > pw * 0.9) { size *= (pw * 0.9) / tw; g.font = font.replace(/(serif|sans-serif|monospace)$/, `${size}px $1`); }
      g.fillText(spaced, cx + pw / 2, cy + ph / 2 + size * 0.04);
      // quad
      m.identity();
      if (r.f) m.makeRotationY(r.f.h).setPosition(r.f.ox, 0, r.f.oz);
      m.multiply(new THREE.Matrix4().makeTranslation(r.x, r.y, r.z)).multiply(new THREE.Matrix4().makeRotationY(r.ry));
      const first = pos.length / 3;
      const corners = [[-r.w / 2, -r.h / 2], [r.w / 2, -r.h / 2], [r.w / 2, r.h / 2], [-r.w / 2, r.h / 2]];
      n.set(0, 0, 1).transformDirection(m);
      const uvs = [[cx / W, 1 - (cy + ph) / H], [(cx + pw) / W, 1 - (cy + ph) / H], [(cx + pw) / W, 1 - cy / H], [cx / W, 1 - cy / H]];
      for (let i = 0; i < 4; i++) {
        v.set(corners[i][0], corners[i][1], 0).applyMatrix4(m);
        pos.push(v.x, v.y, v.z); nor.push(n.x, n.y, n.z); uv.push(uvs[i][0], uvs[i][1]); glow.push(s.glow ?? 0);
      }
      idx.push(first, first + 1, first + 2, first, first + 2, first + 3);
      cx += pw + 4;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('lmGlow', new THREE.Float32BufferAttribute(glow, 1));
    geo.setIndex(idx);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, metalness: 0, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0 });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float lmGlow;\nvarying float vLmGlow;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLmGlow = lmGlow;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLmGlow;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vLmGlow;');
    };
    this.mat = mat;
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = 'landmark:signs';
    this.mesh.receiveShadow = true;
    scene.add(this.mesh);
  }

  setNight(night: number): void { if (this.mat) this.mat.emissiveIntensity = night * 1.4; }

  dispose(): void {
    if (this.mesh) { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mat?.map?.dispose(); this.mat?.dispose(); }
  }
}
