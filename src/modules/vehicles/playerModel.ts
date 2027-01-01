// The player's kaali-peeli: the high-detail version of the taxi with a see-through cabin, separate wheels,
// textured plates and two real headlights.
import * as THREE from 'three';
import { Geo } from './geo';
import { TAXI, lowerBody, greenhouse, taxiDetails, taxiInterior, wheel, type CarParts } from './cars';
import { patchVehicleMaterial, type VehicleUniforms } from './material';

export interface PlayerModel {
  /** position + yaw */
  root: THREE.Group;
  /** roll / pitch / heave relative to the wheels */
  body: THREE.Group;
  /** FL, FR, RL, RR (left = +x). `steer` yaws, `spin` rolls. */
  wheels: { steer: THREE.Group; spin: THREE.Mesh; front: boolean }[];
  lamps: THREE.SpotLight[];
  uniforms: VehicleUniforms;
  glass: THREE.MeshPhysicalMaterial;
  /** daytime opacity of the cabin glass */
  glassOpacity: number;
}

function decalTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const x = c.getContext('2d')!;
  // plate (top half): commercial vehicles carry yellow plates with black characters
  x.fillStyle = '#dcae12'; x.fillRect(0, 0, 512, 128);
  x.strokeStyle = '#151515'; x.lineWidth = 5; x.strokeRect(7, 7, 498, 114);
  x.fillStyle = '#141414';
  x.font = 'bold 74px "DIN Condensed", "Arial Narrow", Arial, sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText('MH 01 CT 4721', 256, 68, 470);
  // a little road dirt
  const grd = x.createLinearGradient(0, 0, 0, 128);
  grd.addColorStop(0, 'rgba(60,45,30,0)'); grd.addColorStop(1, 'rgba(60,45,30,0.35)');
  x.fillStyle = grd; x.fillRect(0, 0, 512, 128);
  // roof sign (bottom half)
  x.fillStyle = '#e9b90e'; x.fillRect(0, 128, 512, 128);
  x.fillStyle = '#121212';
  x.font = 'bold 104px Arial, Helvetica, sans-serif';
  x.fillText('TAXI', 256, 198, 440);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function decalGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
  const quad = (cx: number, cy: number, cz: number, w: number, h: number, facing: number, v0: number, v1: number) => {
    const b = pos.length / 3, hw = (w / 2) * facing;
    pos.push(cx - hw, cy - h / 2, cz, cx + hw, cy - h / 2, cz, cx + hw, cy + h / 2, cz, cx - hw, cy + h / 2, cz);
    uv.push(0, v0, 1, v0, 1, v1, 0, v1);
    for (let i = 0; i < 4; i++) nor.push(0, 0, facing);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  quad(0, 0.54, 2.0, 0.42, 0.105, 1, 0.5, 1); // front plate
  quad(0, 0.6, -1.9925, 0.42, 0.105, -1, 0.5, 1); // rear plate
  quad(0, 1.505, 0.3765, 0.27, 0.07, 1, 0, 0.5); // roof sign, front
  quad(0, 1.505, 0.2835, 0.27, 0.07, -1, 0, 0.5); // roof sign, back
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export function buildPlayerModel(uniforms: VehicleUniforms, shadows: boolean, low = false): PlayerModel {
  const s = TAXI;
  const gPaint = new Geo(), gRest = new Geo(), gGlass = new Geo();
  const parts: CarParts = { paint: gPaint, rest: gRest, glass: gGlass };
  lowerBody(parts, s, 3);
  greenhouse(parts, s, 3);
  taxiDetails(parts, 3);
  taxiInterior(gRest);
  // plate backing boxes
  gRest.box(0, 0.54, 1.996, 0.43, 0.115, 0.006, { c: 0x111111, r: 0.6 });
  gRest.box(0, 0.6, -1.989, 0.43, 0.115, 0.006, { c: 0x111111, r: 0.6 });

  const paintMat = patchVehicleMaterial(new THREE.MeshPhysicalMaterial({ clearcoat: 0.85, clearcoatRoughness: 0.22, side: THREE.DoubleSide }), uniforms, 'paint');
  const restMat = patchVehicleMaterial(new THREE.MeshStandardMaterial(), uniforms, 'rest');
  // On `low` there are no shadows, so the cabin would be lit like the open street and show through as a flat brown
  // panel: darker, denser glass keeps it a hint behind the reflection.
  const glassOpacity = low ? 0.66 : 0.3;
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: low ? 0x2c3a3c : 0x8fa3a0, roughness: 0.04, metalness: 0, transparent: true, opacity: glassOpacity, depthWrite: false, side: THREE.DoubleSide,
    clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: low ? 2.2 : 1.6,
  });
  const decalMat = new THREE.MeshStandardMaterial({ map: decalTexture(), roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  decalMat.emissive.set(0xffffff); decalMat.emissiveMap = decalMat.map; decalMat.emissiveIntensity = 0;

  const root = new THREE.Group();
  root.name = 'player-taxi';
  const body = new THREE.Group();
  root.add(body);
  const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, cast: boolean) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast && shadows; m.receiveShadow = shadows;
    body.add(m);
    return m;
  };
  mk(gPaint.build(), paintMat, true);
  mk(gRest.build(), restMat, true);
  const glass = mk(gGlass.build(), glassMat, false);
  glass.renderOrder = 5;
  const decal = mk(decalGeometry(), decalMat, false);
  decal.userData.decal = true;

  const gWheel = new Geo();
  wheel(gWheel, s.wheelR, s.wheelW, 3, s.hub);
  const wheelGeo = gWheel.build();
  const wheels: PlayerModel['wheels'] = [];
  for (const [x, z, front] of [[s.track, s.axF, true], [-s.track, s.axF, true], [s.track, s.axR, false], [-s.track, s.axR, false]] as [number, number, boolean][]) {
    const steer = new THREE.Group();
    steer.position.set(x, s.wheelR, z);
    const spin = new THREE.Mesh(wheelGeo, restMat);
    if (x < 0) spin.scale.x = -1;
    spin.castShadow = shadows; spin.receiveShadow = shadows;
    steer.add(spin);
    root.add(steer);
    wheels.push({ steer, spin, front });
  }

  const lamps: THREE.SpotLight[] = [];
  // (`low` lights the road with lamp emission and glow sprites only)
  for (const x of low ? [] : [0.55, -0.55]) {
    const l = new THREE.SpotLight(0xffe9c4, 0, 70, 0.52, 0.65, 1.5);
    l.visible = false;
    l.position.set(x, 0.72, 1.98);
    l.target.position.set(x * 1.6, -0.25, 22);
    l.castShadow = false;
    body.add(l, l.target);
    lamps.push(l);
  }
  return { root, body, wheels, lamps, uniforms, glass: glassMat, glassOpacity };
}
