// The sky dome: hazy gradient, sun and moon, stars, sodium city glow and one procedural cloud layer.
// The same shader also renders the (sun-less) sky into the image-based-lighting capture.
import * as THREE from 'three';
import type { Atmosphere } from './atmosphere';

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  // rotation only: the dome is always centred on the camera, and sits on the far plane
  vec4 p = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 );
  gl_Position = p.xyww;
}`;

const FRAG = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uZenith, uHorizon, uGlow, uFog, uGround, uCity;
uniform vec3 uSunDir, uMoonDir, uSunDisc, uMoonDisc;
uniform vec3 uCloudLit, uCloudShade, uFlashDir;
uniform float uGlowAmt, uStars, uCover, uOvercast, uFlash, uEnv, uDither, uTime, uSunSize;
uniform vec2 uCloudOff;
uniform sampler2D uNoise;

float vnoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return texture2D( uNoise, ( i + f + 0.5 ) / 256.0 ).r;
}
float fbm( vec2 p ) {
  float a = 0.5, s = 0.0;
  for ( int i = 0; i < CLOUD_OCTAVES; i ++ ) { s += a * vnoise( p ); p = p * 2.07 + vec2( 17.3, 9.1 ); a *= 0.5; }
  return s;
}
float hash13( vec3 p ) {
  p = fract( p * 0.1031 ); p += dot( p, p.zyx + 31.32 );
  return fract( ( p.x + p.y ) * p.z );
}

void main() {
  vec3 d = normalize( vDir );
  float h = d.y;
  float hz = max( h, 0.0 );

  // ---- gradient: the horizon colour fills the bottom 15 degrees, as it does in thick air
  float g = pow( 1.0 - hz, 3.2 );
  float cosS = dot( d, uSunDir );
  vec2 sunAz = normalize( uSunDir.xz + vec2( 1e-5 ) );
  float az = clamp( dot( normalize( d.xz + vec2( 1e-5 ) ), sunAz ) * 0.5 + 0.5, 0.0, 1.0 );       // 1 towards the sun, 0 opposite
  float towards = pow( az, 2.5 ) * uGlowAmt;
  vec3 hor = mix( uHorizon, uGlow, towards );
  // anti-twilight: the side away from a low sun goes a soft mauve
  hor = mix( hor, hor * vec3( 0.94, 0.90, 1.08 ), ( 1.0 - az ) * uGlowAmt * 0.6 );
  vec3 sky = mix( uZenith, hor, g );
  // the glow band hugs the horizon under the sun
  float band = exp( - hz * 7.0 ) * pow( az, 6.0 ) * uGlowAmt;
  sky += uGlow * band * 0.55;

  // forward scattering round the sun
  float cs = max( cosS, 0.0 );
  vec3 halo = uSunDisc * ( pow( cs, 6.0 ) * 0.0035 + pow( cs, 28.0 ) * 0.009 + pow( cs, 260.0 ) * 0.035 + pow( cs, 2600.0 ) * 0.10 );

  // ---- night: stars and the moon
  vec3 night = vec3( 0.0 );
  if ( uStars > 0.003 && h > 0.0 ) {
    vec3 sp = d * 190.0;
    vec3 ip = floor( sp );
    float rnd = hash13( ip );
    if ( rnd > 0.9962 ) {
      vec3 c = vec3( hash13( ip + 7.1 ), hash13( ip + 13.7 ), hash13( ip + 23.3 ) ) * 0.5 + 0.25;
      float dist = length( fract( sp ) - c );
      float tw = 0.75 + 0.25 * sin( uTime * ( 2.0 + rnd * 40.0 ) + rnd * 100.0 );
      float mag = pow( ( rnd - 0.9962 ) / 0.0038, 2.0 );
      night += mix( vec3( 1.0, 0.86, 0.72 ), vec3( 0.78, 0.86, 1.0 ), hash13( ip + 3.3 ) ) * smoothstep( 0.30, 0.0, dist ) * ( 0.25 + 1.6 * mag ) * tw;
    }
    night *= uStars * smoothstep( 0.04, 0.45, h );
  }
  float moonMask = 0.0;
  vec3 moon = vec3( 0.0 );
  if ( uMoonDisc.r > 0.002 ) {
    float md = length( d - uMoonDir );
    const float MR = 0.0175;
    if ( md < MR * 1.05 ) {
      vec3 t1 = normalize( cross( uMoonDir, vec3( 0.0, 1.0, 0.0 ) ) );
      vec3 t2 = cross( uMoonDir, t1 );
      vec2 q = vec2( dot( d, t1 ), dot( d, t2 ) ) / MR;
      float z = sqrt( max( 0.0, 1.0 - dot( q, q ) ) );
      float lit = smoothstep( - 0.28, 0.12, dot( vec3( q, z ), normalize( vec3( - 0.62, 0.30, 0.72 ) ) ) );
      float maria = 0.72 + 0.28 * smoothstep( 0.35, 0.65, vnoise( q * 2.6 + 11.0 ) * 0.6 + vnoise( q * 6.0 + 3.0 ) * 0.4 );
      moonMask = smoothstep( 1.0, 0.93, length( q ) );
      moon = uMoonDisc * maria * ( 0.55 + 0.45 * z ) * lit * moonMask;
      moonMask *= lit;
    }
    moon += uMoonDisc * ( exp( - md * 42.0 ) * 0.045 + exp( - md * 9.0 ) * 0.010 );
  }

  // ---- sun disc, dimmed and flattened into the haze as it sinks
  float sd = length( d - uSunDir );
  float disc = smoothstep( uSunSize, uSunSize * 0.86, sd );
  vec3 sun = uSunDisc * disc * ( 1.0 - uEnv );

  // ---- clouds
  float dens = 0.0;
  vec3 cloudCol = vec3( 0.0 );
  if ( h > 0.0 ) {
    vec2 cuv = d.xz / ( h + 0.16 ) * 1.25 + uCloudOff;
    float n = fbm( cuv );
    float thr = mix( 0.74, 0.16, uCover );
    float soft = mix( 0.20, 0.34, uOvercast );
    dens = smoothstep( thr, thr + soft, n );
    // light: compare with the density a little further towards the sun
    float n2 = fbm( cuv + sunAz * 0.22 );
    float lightAmt = clamp( 0.55 + ( n - n2 ) * 3.2, 0.0, 1.0 );
    lightAmt = mix( lightAmt, 0.45 + 0.35 * n, uOvercast );
    float thick = smoothstep( thr + soft * 0.4, thr + soft * 2.2, n );
    cloudCol = mix( uCloudShade, uCloudLit, lightAmt * ( 1.0 - 0.45 * thick ) );
    // thin edges near the sun light up
    cloudCol += uSunDisc * pow( cs, 24.0 ) * 0.012 * ( 1.0 - thick ) * ( 1.0 - uOvercast );
    // lightning inside the cloud deck
    float fl = uFlash * ( 0.35 + 0.65 * pow( max( dot( normalize( d.xz + vec2( 1e-5 ) ), uFlashDir.xz ), 0.0 ), 3.0 ) ) * exp( - hz * 2.2 );
    cloudCol += vec3( 0.75, 0.82, 1.0 ) * fl * ( 0.6 + 1.2 * n );
    dens *= smoothstep( 0.0, 0.07, h );
  }

  float sunThrough = 1.0 - dens * 0.96;
  vec3 col = sky + halo * sunThrough + night * ( 1.0 - dens ) * ( 1.0 - moonMask );
  col += ( sun * sunThrough + moon * ( 1.0 - dens * 0.9 ) );
  col = mix( col, cloudCol, dens * mix( 0.88, 1.0, uOvercast ) );

  // ---- the city's sodium glow, and the haze band everything sinks into at the horizon
  col += uCity * ( exp( - hz * 6.5 ) * 0.62 + exp( - hz * 18.0 ) * 0.7 );
  float haze = exp( - hz * HAZE_K );
  vec3 hazeCol = uFog + uGlow * band * 0.45 + halo * 0.6;
  col = mix( col, hazeCol, haze * 0.92 );
  // the sun keeps a dull disc inside the haze
  col += sun * haze * 0.10 * sunThrough;

  if ( uEnv > 0.5 ) {
    // light capture: below the horizon is the city itself, not more sky
    col = mix( col, uGround, smoothstep( 0.02, - 0.10, h ) );
  } else {
    col = mix( col, uFog, smoothstep( 0.0, - 0.012, h ) );
  }

  gl_FragColor = vec4( max( col, vec3( 0.0 ) ), 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // break up banding in the smooth gradients when drawing straight to an 8-bit buffer
  gl_FragColor.rgb += ( fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) - 0.5 ) * uDither / 255.0;
}`;

export interface Sky {
  mesh: THREE.Mesh;
  /** scene holding a second dome for the IBL capture */
  envScene: THREE.Scene;
  uniforms: Record<string, THREE.IUniform>;
  /** push an atmosphere record into the uniforms */
  apply(a: Atmosphere, overcast: number, flash: number, time: number): void;
  dispose(): void;
}

export function createSky(rng: () => number, octaves: number, dither: boolean): Sky {
  // tiling value-noise source
  const N = 256;
  const data = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) { const v = Math.floor(rng() * 256); data[i * 4] = v; data[i * 4 + 1] = v; data[i * 4 + 2] = v; data[i * 4 + 3] = 255; }
  const noise = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.magFilter = noise.minFilter = THREE.LinearFilter;
  noise.generateMipmaps = false;
  noise.needsUpdate = true;

  const v3 = () => ({ value: new THREE.Vector3() });
  const uniforms: Record<string, THREE.IUniform> = {
    uZenith: v3(), uHorizon: v3(), uGlow: v3(), uFog: v3(), uGround: v3(), uCity: v3(),
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonDir: { value: new THREE.Vector3(0, -1, 0) }, uSunDisc: v3(), uMoonDisc: v3(),
    uCloudLit: v3(), uCloudShade: v3(), uFlashDir: { value: new THREE.Vector3(1, 0, 0) },
    uGlowAmt: { value: 0 }, uStars: { value: 0 }, uCover: { value: 0.3 }, uOvercast: { value: 0 }, uFlash: { value: 0 },
    uEnv: { value: 0 }, uDither: { value: dither ? 1 : 0 }, uTime: { value: 0 }, uSunSize: { value: 0.0105 },
    uCloudOff: { value: new THREE.Vector2() }, uNoise: { value: noise },
  };
  const make = (env: boolean) => new THREE.ShaderMaterial({
    name: env ? 'mm-sky-env' : 'mm-sky',
    vertexShader: VERT, fragmentShader: FRAG,
    defines: { CLOUD_OCTAVES: env ? 3 : octaves, HAZE_K: '30.0' },
    // the capture shares every uniform object except the mode switches
    uniforms: env ? { ...uniforms, uEnv: { value: 1 }, uDither: { value: 0 } } : uniforms,
    side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false, toneMapped: true,
  });
  const geo = new THREE.IcosahedronGeometry(1, 4);
  const mesh = new THREE.Mesh(geo, make(false));
  mesh.name = 'mm-sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1000; // after every opaque object: early-z then skips the hidden part of the dome
  mesh.matrixAutoUpdate = false;
  mesh.castShadow = false; mesh.receiveShadow = false;

  const envScene = new THREE.Scene();
  const envMesh = new THREE.Mesh(geo, make(true));
  envMesh.frustumCulled = false;
  envScene.add(envMesh);

  const setV = (name: string, c: [number, number, number]) => (uniforms[name].value as THREE.Vector3).set(c[0], c[1], c[2]);
  return {
    mesh, envScene, uniforms,
    apply(a, overcast, flash, time) {
      setV('uZenith', a.zenith); setV('uHorizon', a.horizon); setV('uGlow', a.glow); setV('uFog', a.fog); setV('uCity', a.city);
      setV('uCloudLit', a.cloudLit); setV('uCloudShade', a.cloudShade); setV('uSunDisc', a.sunDisc); setV('uMoonDisc', a.moonDisc);
      // what the ground sends back up: a dull average of street, roof and tree
      (uniforms.uGround.value as THREE.Vector3).set(
        a.hemiGround[0] * a.hemiI * 0.30 + a.city[0] * 0.8, a.hemiGround[1] * a.hemiI * 0.30 + a.city[1] * 0.8, a.hemiGround[2] * a.hemiI * 0.30 + a.city[2] * 0.8);
      (uniforms.uSunDir.value as THREE.Vector3).copy(a.sunDir);
      (uniforms.uMoonDir.value as THREE.Vector3).copy(a.moonDir);
      uniforms.uGlowAmt.value = a.glowAmt;
      uniforms.uStars.value = a.stars;
      uniforms.uCover.value = a.cover;
      uniforms.uOvercast.value = overcast;
      uniforms.uFlash.value = flash;
      uniforms.uTime.value = time % 600;
      // the low sun looks bigger
      uniforms.uSunSize.value = 0.0105 + 0.004 * Math.max(0, 1 - Math.max(a.sunElev, 0) / 12);
    },
    dispose() { geo.dispose(); (mesh.material as THREE.Material).dispose(); (envMesh.material as THREE.Material).dispose(); noise.dispose(); },
  };
}
