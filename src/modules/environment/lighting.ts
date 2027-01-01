// Sun / moon light with a camera-following shadow map, the hemisphere fill and the image-based light capture.
import * as THREE from 'three';
import type { Quality } from '../../core/types';
import type { Atmosphere } from './atmosphere';

let chunkPatched = false;
/**
 * The shadow map only covers the area round the view. Stock three.js cuts shadows off along a hard square there;
 * fade them out over the last part of the map instead. Done once, before any material is compiled.
 */
function patchShadowFade(): void {
  if (chunkPatched) return;
  chunkPatched = true;
  const key = 'shadowmap_pars_fragment';
  const src = THREE.ShaderChunk[key];
  const needle = ') * 0.2;';
  const at = src.indexOf(needle);
  if (at < 0) return; // a different three.js: keep the stock behaviour
  const fade = `${needle}
				{
					vec2 mmEdge = abs( shadowCoord.xy - 0.5 ) * 2.0;
					shadow = mix( shadow, 1.0, smoothstep( 0.78, 0.97, length( mmEdge ) ) );
				}`;
  THREE.ShaderChunk[key] = src.slice(0, at) + fade + src.slice(at + needle.length);
}

export interface Lighting {
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  /** apply colours and intensities */
  apply(a: Atmosphere, flash: number): void;
  /** re-fit the shadow camera round the current view; call right before rendering */
  fitShadow(camera: THREE.PerspectiveCamera): void;
  /** current shadow coverage radius in metres (0 when shadows are off) */
  shadowRadius(): number;
  dispose(): void;
}

const _fwd = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const _c = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

export function createLighting(scene: THREE.Scene, quality: Quality, shadowsOn: boolean, mapSizeOverride = 0): Lighting {
  if (shadowsOn) patchShadowFade();

  const hemi = new THREE.HemisphereLight(0xffffff, 0x777777, 1);
  hemi.name = 'mm-hemi';
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.name = 'mm-sun';
  scene.add(sun);
  scene.add(sun.target);

  const mapSize = mapSizeOverride || (quality === 'high' ? 4096 : 2048);
  /** smallest coverage radius (street level) */
  const baseRadius = quality === 'high' ? 215 : 175;
  let radius = 0;
  /** shadow softness asked for by the weather (1 = crisp sun) and the blur radius that goes with the current texel size */
  let soft = 1, baseBlur = 2.2;
  /** how far up-light the shadow camera sits: tall towers behind the view still have to cast into it */
  const LIFT = 2600;
  if (shadowsOn) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(mapSize, mapSize);
    sun.shadow.radius = 2.2;
    sun.shadow.camera.near = 20;
  }

  return {
    sun, hemi,
    apply(a, flash) {
      sun.color.setRGB(a.lightColor[0], a.lightColor[1], a.lightColor[2]);
      // keep a trace of light even through the hand-over so the light count (and every shader) stays constant
      sun.intensity = Math.max(a.lightI, 0.0001);
      hemi.color.setRGB(a.hemiSky[0], a.hemiSky[1], a.hemiSky[2]);
      hemi.groundColor.setRGB(a.hemiGround[0], a.hemiGround[1], a.hemiGround[2]);
      hemi.intensity = a.hemiI;
      if (shadowsOn) {
        // overcast: what is left of the sun throws weak, blurred shadows
        sun.shadow.intensity = a.shadowK;
        soft = 1 + (1 - a.shadowK) * 3.2;
        sun.shadow.radius = baseBlur * soft;
      }
      if (flash > 0) {
        // lightning: a cold flat flash over everything
        hemi.color.lerp(_flashCol, Math.min(1, flash));
        hemi.intensity += flash * 2.6;
      }
      if (!shadowsOn) {
        sun.position.copy(a.lightDir).multiplyScalar(1000);
        sun.target.position.set(0, 0, 0);
      }
      _z.copy(a.lightDir);
    },
    fitShadow(camera) {
      if (!shadowsOn) return;
      camera.getWorldDirection(_fwd);
      const cy = Math.max(camera.position.y, 1.5);
      // where the middle of the view meets the ground
      const reach = Math.min(cy / Math.max(-_fwd.y, 0.02), 5200);
      let hx = _fwd.x, hz = _fwd.z;
      const hl = Math.hypot(hx, hz) || 1;
      hx /= hl; hz /= hl;
      const ground = reach * hl; // horizontal distance to that point
      // radius: fixed at street level, grows with the view when looking down from a height. Quantised so the texel
      // grid (and with it the snapping) only changes in steps.
      const want = Math.max(baseRadius, Math.min(2400, reach * 0.8));
      const step = Math.pow(2, 0.25);
      radius = Math.min(2400, baseRadius * Math.pow(step, Math.ceil(Math.log(want / baseRadius) / Math.log(step) - 1e-6)));
      // the strip of ground the view can see starts at `nearG` and ends at `farG` (often the horizon): centre the map
      // on it, keeping ~half a radius behind the near edge so casters behind the camera still reach into view
      const pitch = Math.asin(THREE.MathUtils.clamp(-_fwd.y, -1, 1));
      const half = (camera.fov * Math.PI) / 360;
      const lo = pitch + half, hi = pitch - half;
      const nearG = lo > 0.02 ? THREE.MathUtils.clamp(cy / Math.tan(lo), -radius, radius * 0.4) : radius * 0.4;
      const farG = hi > 0.02 ? cy / Math.tan(hi) : Infinity;
      const ahead = farG - nearG < radius * 1.5 ? (nearG + farG) / 2 : Math.min(nearG + radius * 0.55, Math.max(ground, radius * 0.55));
      _c.set(camera.position.x + hx * ahead, 0, camera.position.z + hz * ahead);

      // light-space basis, the same one DirectionalLightShadow builds with lookAt
      _x.crossVectors(_up, _z).normalize();
      _y.crossVectors(_z, _x).normalize();
      const texel = (2 * radius) / mapSize;
      const sx = Math.round(_c.dot(_x) / texel) * texel, sy = Math.round(_c.dot(_y) / texel) * texel, sz = _c.dot(_z);
      _c.set(0, 0, 0).addScaledVector(_x, sx).addScaledVector(_y, sy).addScaledVector(_z, sz);

      sun.target.position.copy(_c);
      sun.position.copy(_c).addScaledVector(_z, LIFT);
      sun.target.updateMatrixWorld();
      sun.updateMatrixWorld();
      const cam = sun.shadow.camera;
      const far = LIFT + radius * 1.1 + 400;
      if (cam.right !== radius || cam.far !== far) {
        cam.left = -radius; cam.right = radius; cam.top = radius; cam.bottom = -radius;
        cam.far = far;
        cam.updateProjectionMatrix();
        // biases in world terms: about a texel and a half along the normal, a few centimetres in depth
        sun.shadow.normalBias = texel * 1.6;
        sun.shadow.bias = -Math.max(0.05, texel * 0.5) / (far - cam.near);
        baseBlur = texel > 0.5 ? 1.3 : 2.2;
        sun.shadow.radius = baseBlur * soft;
      }
    },
    shadowRadius: () => radius,
    dispose() { scene.remove(sun, sun.target, hemi); sun.dispose(); hemi.dispose(); },
  };
}
const _flashCol = new THREE.Color(0.82, 0.88, 1.0);

/** Image-based lighting: the sky captured into a PMREM, refreshed only when the light has changed noticeably. */
export interface EnvCapture {
  /** returns true when it re-rendered */
  update(renderer: THREE.WebGLRenderer, scene: THREE.Scene, envScene: THREE.Scene, signature: number[], force?: boolean): boolean;
  dispose(): void;
}

export function createEnvCapture(renderer: THREE.WebGLRenderer): EnvCapture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  let current: THREE.WebGLRenderTarget | null = null;
  let last: number[] = [];
  let lastAt = -1e9;
  return {
    update(rendererArg, scene, envScene, signature, force = false) {
      const now = performance.now();
      if (!force) {
        if (now - lastAt < 1400) return false;
        let changed = last.length !== signature.length;
        for (let i = 0; i < signature.length && !changed; i++) if (Math.abs(signature[i] - last[i]) >= 1) changed = true;
        if (!changed) return false;
      }
      last.length = signature.length;
      for (let i = 0; i < signature.length; i++) last[i] = signature[i];
      lastAt = now;
      const prevTarget = rendererArg.getRenderTarget();
      const xr = rendererArg.xr.enabled;
      rendererArg.xr.enabled = false;
      const next = pmrem.fromScene(envScene, 0, 0.1, 10, { size: 256 });
      rendererArg.xr.enabled = xr;
      rendererArg.setRenderTarget(prevTarget);
      scene.environment = next.texture;
      if (current) current.dispose();
      current = next;
      return true;
    },
    dispose() { if (current) current.dispose(); pmrem.dispose(); },
  };
}
