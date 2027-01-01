// Draws every visible person: two builds (male / female) x three levels of detail = six instanced meshes, refilled
// each frame from whatever the crowd, the static scenes and the passengers hand in, plus one mesh of blob shadows.
import * as THREE from 'three';
import type { GameContext } from '../../core/types';
import { buildFigure, createFigureMaterials, RIG_F, RIG_M, type FigureMaterials } from './figure';

const CAP = [[110, 110], [360, 360], [900, 900]]; // instances per lod, per build
/** distance (m) below which lod 0 and lod 1 are used */
export const LOD_NEAR = 15, LOD_MID = 46;

interface Slot { mesh: THREE.InstancedMesh; mat: Float32Array; anim: Float32Array; colA: Float32Array; colB: Float32Array; n: number; cap: number; attrs: THREE.InstancedBufferAttribute[] }

export class FigureRenderer {
  private slots: Slot[] = []; // index = grp * 3 + lod
  private mats: FigureMaterials[] = [];
  private blob: THREE.InstancedMesh;
  private blobArr: Float32Array;
  private blobN = 0;
  private blobCap = 1400;
  private blobMat: THREE.ShaderMaterial;
  tris = [0, 0, 0, 0, 0, 0];
  group = new THREE.Group();

  constructor(ctx: GameContext) {
    const shadows = ctx.quality !== 'low';
    for (let grp = 0; grp < 2; grp++) {
      const fm = createFigureMaterials(grp ? RIG_F : RIG_M);
      this.mats.push(fm);
      for (let lod = 0; lod < 3; lod++) {
        const geo = buildFigure(grp === 1, lod as 0 | 1 | 2);
        const cap = CAP[lod][grp];
        const mesh = new THREE.InstancedMesh(geo, fm.material, cap);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        const mk = (name: string) => {
          const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
          a.setUsage(THREE.DynamicDrawUsage);
          geo.setAttribute(name, a);
          return a;
        };
        const anim = mk('iAnim'), colA = mk('iColA'), colB = mk('iColB');
        mesh.customDepthMaterial = fm.depth;
        mesh.castShadow = shadows && (lod === 0 || (lod === 1 && ctx.quality === 'high'));
        mesh.receiveShadow = lod < 2;
        mesh.frustumCulled = false;
        mesh.count = 0;
        mesh.name = `people-${grp ? 'f' : 'm'}${lod}`;
        this.group.add(mesh);
        this.tris[grp * 3 + lod] = geo.index!.count / 3;
        this.slots.push({ mesh, mat: mesh.instanceMatrix.array as Float32Array, anim: anim.array as Float32Array, colA: colA.array as Float32Array, colB: colB.array as Float32Array, n: 0, cap, attrs: [mesh.instanceMatrix as unknown as THREE.InstancedBufferAttribute, anim, colA, colB] });
      }
    }
    // soft contact shadow under everyone (the only shadow for far figures, and for all of them on `low`)
    const q = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.blobArr = new Float32Array(this.blobCap * 4);
    const ia = new THREE.InstancedBufferAttribute(this.blobArr, 4);
    ia.setUsage(THREE.DynamicDrawUsage);
    q.setAttribute('iBlob', ia);
    this.blobMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uAlpha: { value: 0.4 } }]),
      vertexShader: /* glsl */ `
        attribute vec4 iBlob; varying vec2 vUv;
        #include <fog_pars_vertex>
        void main() {
          vUv = uv * 2.0 - 1.0;
          vec4 mvPosition = modelViewMatrix * vec4(position.x * iBlob.w + iBlob.x, iBlob.y, position.z * iBlob.w + iBlob.z, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform float uAlpha; varying vec2 vUv;
        #include <fog_pars_fragment>
        void main() {
          float r = dot(vUv, vUv);
          float a = uAlpha * (1.0 - smoothstep(0.0, 1.0, r));
          if (a < 0.004) discard;
          gl_FragColor = vec4(0.02, 0.02, 0.025, a);
        }`,
      transparent: true, depthWrite: false, fog: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    this.blob = new THREE.InstancedMesh(q, this.blobMat, this.blobCap);
    this.blob.frustumCulled = false;
    this.blob.count = 0;
    this.blob.renderOrder = 2;
    this.blob.name = 'people-blobs';
    this.group.add(this.blob);
    ctx.scene.add(this.group);
  }

  begin(time: number, blobAlpha: number): void {
    for (const s of this.slots) s.n = 0;
    this.blobN = 0;
    for (const m of this.mats) m.uniforms.uTime.value = time;
    this.blobMat.uniforms.uAlpha.value = blobAlpha;
  }

  /** Queue one figure. Colours are 0xRRGGBB sRGB integers. Returns false when the pool for that lod is full. */
  add(grp: number, lod: number, x: number, y: number, z: number, heading: number, sx: number, sy: number, sz: number,
    phase: number, pose: number, gait: number, arm: number,
    skin: number, hair: number, top: number, bottom: number, shoe: number, accent: number, bits: number, bag: number): boolean {
    let s = this.slots[grp * 3 + lod];
    if (s.n >= s.cap) {
      if (lod < 2) { s = this.slots[grp * 3 + lod + 1]; if (s.n >= s.cap) return false; } else return false;
    }
    const i = s.n++, m = s.mat, o = i * 16;
    const c = Math.cos(heading), sn = Math.sin(heading);
    m[o] = c * sx; m[o + 1] = 0; m[o + 2] = -sn * sx; m[o + 3] = 0;
    m[o + 4] = 0; m[o + 5] = sy; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = sn * sz; m[o + 9] = 0; m[o + 10] = c * sz; m[o + 11] = 0;
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    const k = i * 4;
    s.anim[k] = phase; s.anim[k + 1] = pose; s.anim[k + 2] = gait; s.anim[k + 3] = arm;
    s.colA[k] = skin; s.colA[k + 1] = hair; s.colA[k + 2] = top; s.colA[k + 3] = bottom;
    s.colB[k] = shoe; s.colB[k + 1] = accent; s.colB[k + 2] = bits; s.colB[k + 3] = bag;
    return true;
  }

  addBlob(x: number, y: number, z: number, size: number): void {
    if (this.blobN >= this.blobCap) return;
    const k = this.blobN++ * 4, a = this.blobArr;
    a[k] = x; a[k + 1] = y; a[k + 2] = z; a[k + 3] = size;
  }

  end(): void {
    for (const s of this.slots) {
      s.mesh.count = s.n;
      s.mesh.visible = s.n > 0;
      if (!s.n) continue;
      for (const a of s.attrs) { a.clearUpdateRanges(); a.addUpdateRange(0, s.n * a.itemSize); a.needsUpdate = true; }
    }
    this.blob.count = this.blobN;
    this.blob.visible = this.blobN > 0;
    if (this.blobN) {
      const a = this.blob.geometry.getAttribute('iBlob') as THREE.InstancedBufferAttribute;
      a.clearUpdateRanges(); a.addUpdateRange(0, this.blobN * 4); a.needsUpdate = true;
    }
  }

  counts(): number[] { return this.slots.map((s) => s.n); }

  dispose(): void {
    this.group.removeFromParent();
    for (const s of this.slots) s.mesh.geometry.dispose();
    for (const m of this.mats) { m.material.dispose(); m.depth.dispose(); }
    this.blob.geometry.dispose(); this.blobMat.dispose();
  }
}
