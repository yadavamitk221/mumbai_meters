// Monsoon rain: one instanced draw call of motion-blurred streaks that live in a box wrapped round the camera.
import * as THREE from 'three';
import type { Quality } from '../../core/types';

const VERT = /* glsl */ `
attribute vec4 aDrop;            // xyz: position in the unit box, w: random seed
uniform vec3 uCenter, uBox, uVel, uRelVel;
uniform float uTime, uRain, uStreak, uWidth, uPixel;
varying vec2 vUv;
varying float vAlpha;
void main() {
  float seed = aDrop.w;
  float sp = 0.78 + 0.44 * fract( seed * 7.31 );
  vec3 p = aDrop.xyz * uBox + uVel * sp * uTime;
  vec3 rel = mod( p - uCenter, uBox ) - 0.5 * uBox;
  vec3 world = uCenter + rel;
  // head and tail of the streak: where the drop is, and where it was when the "shutter" opened
  vec4 a = viewMatrix * vec4( world, 1.0 );
  vec4 b = viewMatrix * vec4( world - uRelVel * sp * uStreak, 1.0 );
  vec4 v = mix( a, b, position.y );
  vec2 dir = b.xy / max( - b.z, 0.05 ) - a.xy / max( - a.z, 0.05 );
  dir = normalize( dir + vec2( 1e-6, 0.0 ) );
  float dist = max( - v.z, 0.05 );
  float px = dist * uPixel;                       // size of one pixel at this depth
  float w = max( uWidth, px * 1.15 );
  v.xy += vec2( - dir.y, dir.x ) * position.x * w;
  gl_Position = projectionMatrix * v;
  vec3 e = abs( rel ) / ( 0.5 * uBox );
  float edge = 1.0 - smoothstep( 0.78, 1.0, max( e.x, max( e.y, e.z ) ) );
  // far streaks are thinner than a pixel: keep their width, lose their brightness instead
  vAlpha = clamp( uWidth / ( px * 1.15 ), 0.10, 1.0 ) * edge * smoothstep( 0.8, 3.5, dist );
  if ( seed > uRain ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
  vUv = vec2( position.x + 0.5, position.y );
}`;

const FRAG = /* glsl */ `
precision highp float;
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;
varying float vAlpha;
void main() {
  float across = 1.0 - abs( vUv.x * 2.0 - 1.0 );
  float along = smoothstep( 0.0, 0.12, vUv.y ) * smoothstep( 1.0, 0.25, vUv.y );
  float alpha = uOpacity * vAlpha * across * along;
  if ( alpha < 0.003 ) discard;
  gl_FragColor = vec4( uColor, alpha );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export interface Rain {
  mesh: THREE.Mesh;
  /**
   * @param intensity visible rain 0..1
   * @param wind      wind vector on the ground plane in m/s
   * @param color     linear colour of the streaks
   */
  update(dt: number, camera: THREE.PerspectiveCamera, intensity: number, windX: number, windZ: number, color: [number, number, number], viewportHeight: number): void;
  dispose(): void;
}

const _fwd = new THREE.Vector3(), _camVel = new THREE.Vector3(), _last = new THREE.Vector3();

export function createRain(rng: () => number, quality: Quality): Rain {
  const count = quality === 'high' ? 14000 : quality === 'medium' ? 8000 : 4000;
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const drops = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) { drops[i * 4] = rng(); drops[i * 4 + 1] = rng(); drops[i * 4 + 2] = rng(); drops[i * 4 + 3] = (i + 0.5) / count; }
  geo.setAttribute('aDrop', new THREE.InstancedBufferAttribute(drops, 4));
  geo.instanceCount = count;

  const uniforms = {
    uCenter: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(34, 24, 34) },
    uVel: { value: new THREE.Vector3(0, -9.5, 0) }, uRelVel: { value: new THREE.Vector3(0, -9.5, 0) },
    uTime: { value: 0 }, uRain: { value: 0 }, uStreak: { value: 0.05 }, uWidth: { value: 0.008 }, uPixel: { value: 0.0015 },
    uColor: { value: new THREE.Color(0.7, 0.75, 0.8) }, uOpacity: { value: 0.5 },
  };
  const mat = new THREE.ShaderMaterial({
    name: 'mm-rain', vertexShader: VERT, fragmentShader: FRAG, uniforms,
    transparent: true, depthWrite: false, depthTest: true, fog: false, side: THREE.DoubleSide, toneMapped: true,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'mm-rain';
  mesh.frustumCulled = false;
  mesh.renderOrder = 2000; // over every other transparent surface
  mesh.visible = false;
  mesh.castShadow = false; mesh.receiveShadow = false;

  let t = 0, first = true;
  return {
    mesh,
    update(dt, camera, intensity, windX, windZ, color, viewportHeight) {
      if (first) { _last.copy(camera.position); first = false; }
      // camera velocity (for the streak direction when driving through the rain); ignore teleports
      if (dt > 1e-4) {
        const vx = (camera.position.x - _last.x) / dt, vy = (camera.position.y - _last.y) / dt, vz = (camera.position.z - _last.z) / dt;
        if (vx * vx + vy * vy + vz * vz < 70 * 70) _camVel.lerp(_fwd.set(vx, vy, vz), Math.min(1, dt * 8)); else _camVel.set(0, 0, 0);
      }
      _last.copy(camera.position);
      mesh.visible = intensity > 0.004;
      if (!mesh.visible) return;
      t = (t + dt) % 900;
      uniforms.uTime.value = t;
      uniforms.uRain.value = Math.pow(Math.min(1, intensity), 1.3);
      uniforms.uVel.value.set(windX, -9.8 - 2.5 * intensity, windZ);
      uniforms.uRelVel.value.copy(uniforms.uVel.value).sub(_camVel);
      camera.getWorldDirection(_fwd);
      uniforms.uCenter.value.set(camera.position.x + _fwd.x * 11, camera.position.y + 3 + _fwd.y * 6, camera.position.z + _fwd.z * 11);
      uniforms.uPixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, viewportHeight);
      uniforms.uColor.value.setRGB(color[0], color[1], color[2]);
      uniforms.uOpacity.value = 0.26 + 0.14 * intensity;
    },
    dispose() { geo.dispose(); mat.dispose(); },
  };
}
