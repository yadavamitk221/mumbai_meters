// Rendering for every non-player vehicle.
//   near  one InstancedMesh per body type holding the detailed model (a handful of vehicles round the camera)
//   far   ONE BatchedMesh holding the medium and the distant model of every type: a single multi-draw call for all the
//         rest of the traffic and the parked rows, whatever mix of types is on screen
// The level of detail follows the distance to the CAMERA, instances outside the view are skipped, and everything is
// rewritten every frame (a few hundred matrices).
import * as THREE from 'three';
import type { Geo } from './geo';

import { makeFleetMaterial, type VehicleUniforms } from './material';

export interface FleetType {
  name: string;
  /** detailed, medium and distant models */
  geo: [Geo, Geo, Geo];
  /** bounding length / width / height, metres */
  len: number;
  wid: number;
  hgt: number;
  /** room for detailed instances */
  capNear: number;
  castShadow: boolean;
  /** distances (from the camera) at which the medium and the distant model take over */
  lod: [number, number];
}

const _m4 = new THREE.Matrix4();
const _v4 = new THREE.Vector4();
const _fwd = new THREE.Vector3();

export class Fleet {
  readonly meshes: THREE.InstancedMesh[] = [];
  readonly batch: THREE.BatchedMesh | null = null;
  /** fallback when the browser has no multi-draw: one InstancedMesh per type for the distant model */
  readonly farMeshes: THREE.InstancedMesh[] = [];
  readonly material: THREE.MeshStandardMaterial;
  readonly group = new THREE.Group();
  /** triangles per type and level */
  readonly tris: number[][] = [];
  /** drawn last frame: instances per level, triangles */
  readonly drawn = [0, 0, 0];
  drawnTris = 0;

  private mats: Float32Array[] = [];
  private cols: Float32Array[] = [];
  private brakes: Float32Array[] = [];
  private brakeAttr: THREE.InstancedBufferAttribute[] = [];
  private cap: number[] = [];
  private count: number[] = [];
  private lod0: Float32Array;
  private lod1: Float32Array;
  private rad: Float32Array;
  private types: FleetType[];
  // batch state
  private geoId: number[][] = [];
  private batchCap = 0;
  private batchN = 0;
  private batchPrev = 0;
  private batchGeo: Int16Array = new Int16Array(0);
  // camera, refreshed in begin()
  private cx = 0; private cy = 0; private cz = 0; private fx = 0; private fz = 1; private tanH = 1; private cull = false;
  /** multiplies the LOD distances (a narrower lens sees further) */
  private lodK = 1;

  constructor(types: FleetType[], uniforms: VehicleUniforms, shadows: boolean, opts: { coat: boolean; batch: boolean; maxFar: number }) {
    this.types = types;
    this.material = makeFleetMaterial(uniforms, opts.coat);
    this.lod0 = new Float32Array(types.length);
    this.lod1 = new Float32Array(types.length);
    this.rad = new Float32Array(types.length);
    const mk = (t: FleetType, g: Geo, capacity: number, name: string, cast: boolean) => {
      const geo = g.build();
      const brake = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
      brake.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('iBrake', brake);
      const mesh = new THREE.InstancedMesh(geo, this.material, capacity);
      mesh.name = name;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3);
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = cast;
      mesh.receiveShadow = shadows;
      mesh.count = 0;
      mesh.visible = false;
      this.group.add(mesh);
      this.mats.push(mesh.instanceMatrix.array as Float32Array);
      this.cols.push(mesh.instanceColor.array as Float32Array);
      this.brakes.push(brake.array as Float32Array);
      this.brakeAttr.push(brake);
      this.cap.push(capacity);
      this.count.push(0);
      return mesh;
    };
    types.forEach((t, i) => {
      this.lod0[i] = t.lod[0]; this.lod1[i] = t.lod[1];
      this.rad[i] = Math.hypot(t.len, t.wid) / 2 + 0.6;
      this.tris.push(t.geo.map((g) => g.triCount));
      this.meshes.push(mk(t, t.geo[0], t.capNear, 'veh-' + t.name, shadows && t.castShadow));
    });
    if (opts.batch) {
      let nv = 0, ni = 0;
      for (const t of types) for (const g of [t.geo[1], t.geo[2]]) { nv += g.vertexCount; ni += g.idx.length; }
      const batch = new THREE.BatchedMesh(opts.maxFar, nv, ni, this.material);
      batch.name = 'veh-far';
      batch.frustumCulled = false; batch.perObjectFrustumCulled = false; batch.sortObjects = false;
      batch.castShadow = false; batch.receiveShadow = shadows;
      for (const t of types) this.geoId.push([-1, batch.addGeometry(t.geo[1].build()), batch.addGeometry(t.geo[2].build())]);
      this.batchGeo = new Int16Array(opts.maxFar).fill(-1);
      for (let i = 0; i < opts.maxFar; i++) {
        const id = batch.addInstance(this.geoId[0][1]);
        if (id !== i) throw new Error('vehicles: unexpected batch instance id');
        batch.setColorAt(i, _v4.set(1, 1, 1, 0));
        batch.setVisibleAt(i, false);
        this.batchGeo[i] = this.geoId[0][1];
      }
      this.batchCap = opts.maxFar;
      batch.visible = false;
      this.group.add(batch);
      this.batch = batch;
    } else {
      // no multi-draw: the distant model of each type in its own InstancedMesh, the detailed one stays in use further out
      types.forEach((t, i) => {
        this.lod0[i] = t.lod[0] * 1.5; this.lod1[i] = t.lod[0] * 1.5;
        this.farMeshes.push(mk(t, t.geo[2], Math.max(8, Math.min(opts.maxFar, t.capNear * 4)), 'veh-' + t.name + '-far', false));
      });
    }
  }

  /** Start a frame. */
  begin(camera: THREE.PerspectiveCamera): void {
    for (let i = 0; i < this.count.length; i++) this.count[i] = 0;
    this.batchN = 0;
    this.drawn[0] = this.drawn[1] = this.drawn[2] = 0; this.drawnTris = 0;
    const p = camera.position;
    this.cx = p.x; this.cy = p.y; this.cz = p.z;
    camera.getWorldDirection(_fwd);
    const fl = Math.hypot(_fwd.x, _fwd.z);
    // looking steeply down (aerial views): the ground footprint of the view is no simple wedge, so draw everything
    this.cull = fl > 0.55;
    this.fx = _fwd.x / (fl || 1); this.fz = _fwd.z / (fl || 1);
    const tanV = Math.tan((camera.fov * Math.PI) / 360);
    this.tanH = (tanV * camera.aspect) / Math.max(fl, 0.55) * 1.12 + 0.05;
    this.lodK = Math.min(2.2, Math.max(0.8, 0.5774 / tanV));
  }

  /**
   * Draw one vehicle. `lean` rolls about the direction of travel (positive = to the right). r, g, b are linear.
   * `brake` < 0 marks a parked vehicle (nobody inside). `lod` is the level it had last frame (-1 = none), used for a
   * little hysteresis; `force` >= 0 pins the level. Returns the level used, or -1 when it was out of view.
   */
  push(type: number, x: number, y: number, z: number, heading: number, lean: number, r: number, g: number, b: number, brake: number, lod = -1, force = -1): number {
    const dx = x - this.cx, dz = z - this.cz;
    const d2 = dx * dx + dz * dz;
    const R = this.rad[type];
    if (this.cull && d2 > 400) {
      const along = dx * this.fx + dz * this.fz;
      const side = Math.abs(dx * this.fz - dz * this.fx);
      const pad = R + 3 + this.cy * 1.6;
      if (along < -pad || side > Math.max(along, 0) * this.tanH + pad) return -1;
    }
    let lv: number;
    if (force >= 0) lv = force;
    else {
      const k = this.lodK, a = this.lod0[type] * k * (lod === 0 ? 1.08 : lod > 0 ? 0.95 : 1), c = this.lod1[type] * k * (lod === 2 ? 0.95 : lod >= 0 ? 1.06 : 1);
      const dy = this.cy - y;
      const d3 = d2 + dy * dy;
      lv = d3 < a * a ? 0 : d3 < c * c ? 1 : 2;
    }
    if (!this.batch && lv === 1) lv = 2;
    let slot = lv === 0 ? type : -1;
    if (slot >= 0 && this.count[slot] >= this.cap[slot]) { slot = -1; lv = this.batch ? 1 : 2; }
    const sh = Math.sin(heading), ch = Math.cos(heading), sa = Math.sin(lean), ca = Math.cos(lean);
    if (slot < 0 && !this.batch) { slot = this.types.length + type; if (this.count[slot] >= this.cap[slot]) return -1; }
    if (slot >= 0) {
      const i = this.count[slot]++;
      const m = this.mats[slot], o = i * 16;
      m[o] = ch * ca; m[o + 1] = sa; m[o + 2] = -sh * ca; m[o + 3] = 0;
      m[o + 4] = -ch * sa; m[o + 5] = ca; m[o + 6] = sh * sa; m[o + 7] = 0;
      m[o + 8] = sh; m[o + 9] = 0; m[o + 10] = ch; m[o + 11] = 0;
      m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
      const c = this.cols[slot];
      c[i * 3] = r; c[i * 3 + 1] = g; c[i * 3 + 2] = b;
      this.brakes[slot][i] = brake;
    } else {
      const i = this.batchN;
      if (i >= this.batchCap) return -1;
      this.batchN = i + 1;
      const batch = this.batch!;
      const e = _m4.elements;
      e[0] = ch * ca; e[1] = sa; e[2] = -sh * ca; e[3] = 0;
      e[4] = -ch * sa; e[5] = ca; e[6] = sh * sa; e[7] = 0;
      e[8] = sh; e[9] = 0; e[10] = ch; e[11] = 0;
      e[12] = x; e[13] = y; e[14] = z; e[15] = 1;
      batch.setMatrixAt(i, _m4);
      batch.setColorAt(i, _v4.set(r, g, b, brake));
      const gid = this.geoId[type][lv];
      if (this.batchGeo[i] !== gid) { this.batchGeo[i] = gid; batch.setGeometryIdAt(i, gid); }
    }
    this.drawn[lv]++;
    this.drawnTris += this.tris[type][lv];
    return lv;
  }

  end(): number {
    for (let i = 0; i < this.count.length; i++) {
      const mesh = i < this.meshes.length ? this.meshes[i] : this.farMeshes[i - this.meshes.length], n = this.count[i];
      mesh.count = n;
      mesh.visible = n > 0;
      if (n > 0) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor!.needsUpdate = true;
        this.brakeAttr[i].needsUpdate = true;
      }
    }
    const batch = this.batch;
    if (batch) {
      const n = this.batchN, prev = this.batchPrev;
      for (let i = prev; i < n; i++) batch.setVisibleAt(i, true);
      for (let i = n; i < prev; i++) batch.setVisibleAt(i, false);
      this.batchPrev = n;
      batch.visible = n > 0;
    }
    return this.drawnTris;
  }
}

/** Soft dark blobs under vehicles: a cheap contact shadow that works at every quality level. */
export class ShadowBlobs {
  readonly mesh: THREE.InstancedMesh;
  private arr: Float32Array;
  private n = 0;
  private max: number;

  constructor(max: number) {
    this.max = max;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d')!;
    const img = x.createImageData(64, 64);
    for (let j = 0; j < 64; j++)
      for (let i = 0; i < 64; i++) {
        // rounded-rectangle falloff
        const u = Math.abs((i + 0.5) / 32 - 1), v = Math.abs((j + 0.5) / 32 - 1);
        const d = Math.pow(Math.pow(u, 4) + Math.pow(v, 4), 0.25);
        const a = Math.max(0, 1 - d);
        const o = (j * 64 + i) * 4;
        img.data[o] = img.data[o + 1] = img.data[o + 2] = 0;
        img.data[o + 3] = Math.round(255 * Math.min(1, Math.pow(a * 2.4, 1.4)));
      }
    x.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.62, depthWrite: false, color: 0x000000, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.arr = this.mesh.instanceMatrix.array as Float32Array;
  }

  set opacity(v: number) { (this.mesh.material as THREE.MeshBasicMaterial).opacity = v; }
  begin(): void { this.n = 0; }
  add(x: number, y: number, z: number, heading: number, wid: number, len: number): void {
    if (this.n >= this.max) return;
    const o = this.n++ * 16, m = this.arr;
    const sh = Math.sin(heading), ch = Math.cos(heading);
    m[o] = ch * wid; m[o + 1] = 0; m[o + 2] = -sh * wid; m[o + 3] = 0;
    m[o + 4] = 0; m[o + 5] = 1; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = sh * len; m[o + 9] = 0; m[o + 10] = ch * len; m[o + 11] = 0;
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
  }
  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
