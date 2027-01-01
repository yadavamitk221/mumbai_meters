// Post-processing chain. A small hand-rolled composer (three r188 no longer ships an ambient-occlusion pass for
// WebGLRenderer, and the stock EffectComposer would resolve the MSAA buffer once per pass):
//
//   scene → HDR multisampled target (+ depth on `high`)
//   high only: half-resolution ambient occlusion from depth, depth-aware blur
//   bloom: thresholded half-resolution pre-filter, 4 more down-samples, tent up-samples
//   output: AO × scene + bloom → tone mapping → sRGB → gentle grade, vignette, dither → screen
//
// `low` quality never builds any of this.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;

const DEPTH_FNS = /* glsl */ `
uniform sampler2D tDepth;
uniform vec2 uNearFar;      // camera near, far
uniform vec2 uProjInv;      // 1 / P[0][0], 1 / P[1][1]
uniform vec2 uDepthSize;    // depth buffer size in texels
// Half-resolution pixel centres sit exactly on the corner between four depth texels, where nearest sampling is a coin
// toss. Always read (and reconstruct from) one well-defined texel centre.
vec2 snapUv( vec2 uv ) { return ( floor( uv * uDepthSize + 0.25 ) + 0.5 ) / uDepthSize; }
float viewZ( vec2 uv ) {
  float d = texture2D( tDepth, snapUv( uv ) ).x;
  return ( uNearFar.x * uNearFar.y ) / ( ( uNearFar.y - uNearFar.x ) * d - uNearFar.y );   // negative in front of the camera
}
vec3 viewPos( vec2 uv ) {
  vec2 s = snapUv( uv );
  float d = texture2D( tDepth, s ).x;
  float z = ( uNearFar.x * uNearFar.y ) / ( ( uNearFar.y - uNearFar.x ) * d - uNearFar.y );
  return vec3( ( s * 2.0 - 1.0 ) * uProjInv * - z, z );
}`;

const AO_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
${DEPTH_FNS}
uniform vec2 uTexel;        // one texel of the depth buffer
uniform float uRadius;      // metres
uniform float uProjScale;   // P[1][1] * 0.5: metres → uv at unit depth
uniform float uAspect;
#define SAMPLES 9
void main() {
  float raw = texture2D( tDepth, snapUv( vUv ) ).x;
  if ( raw >= 0.99999 ) { gl_FragColor = vec4( 1.0 ); return; }
  vec3 P = viewPos( vUv );
  float dist = - P.z;
  if ( dist > 190.0 ) { gl_FragColor = vec4( 1.0 ); return; }
  // normal from depth: on each axis use the neighbour that is on the same surface
  vec3 px = viewPos( vUv + vec2( uTexel.x, 0.0 ) ), nx = viewPos( vUv - vec2( uTexel.x, 0.0 ) );
  vec3 py = viewPos( vUv + vec2( 0.0, uTexel.y ) ), ny = viewPos( vUv - vec2( 0.0, uTexel.y ) );
  vec3 dx = abs( px.z - P.z ) < abs( P.z - nx.z ) ? px - P : P - nx;
  vec3 dy = abs( py.z - P.z ) < abs( P.z - ny.z ) ? py - P : P - ny;
  vec3 N = normalize( cross( dx, dy ) );

  float rUv = min( uRadius * uProjScale / dist, 0.09 );
  float R = rUv * dist / uProjScale;                 // the radius actually used, back in metres
  float R2 = R * R;
  float phi = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) * 6.2831853;
  float bias = 0.012 + 0.0022 * dist;
  float sum = 0.0;
  for ( int i = 0; i < SAMPLES; i ++ ) {
    float t = ( float( i ) + 0.5 ) / float( SAMPLES );
    float a = phi + float( i ) * 2.39996323;
    vec2 o = vec2( cos( a ), sin( a ) ) * sqrt( t ) * rUv;
    o.x /= uAspect;
    vec3 v = viewPos( vUv + o ) - P;
    float vv = dot( v, v );
    float vn = dot( v, N );
    float f = max( R2 - vv, 0.0 );
    sum += f * f * f * max( ( vn - bias ) / ( vv + 0.01 ), 0.0 );
  }
  float ao = max( 0.0, 1.0 - sum * 5.0 / ( R2 * R2 * R2 * float( SAMPLES ) ) );
  ao = mix( ao, 1.0, smoothstep( 110.0, 185.0, dist ) );
  gl_FragColor = vec4( ao, ao, ao, 1.0 );
}`;

const AO_BLUR_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
${DEPTH_FNS}
uniform sampler2D tAO;
uniform vec2 uAOTexel;
void main() {
  float z0 = viewZ( vUv );
  float sum = 0.0, wsum = 0.0;
  for ( int y = -1; y <= 2; y ++ ) {
    for ( int x = -1; x <= 2; x ++ ) {
      vec2 uv = vUv + ( vec2( float( x ), float( y ) ) - 0.5 ) * uAOTexel;
      float z = viewZ( uv );
      float w = max( 0.0, 1.0 - abs( z - z0 ) / ( 0.04 * abs( z0 ) + 0.05 ) ) + 0.0005;
      sum += texture2D( tAO, uv ).r * w;
      wsum += w;
    }
  }
  float ao = sum / wsum;
  gl_FragColor = vec4( ao, ao, ao, 1.0 );
}`;

const PREFILTER_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uThreshold, uKnee;
vec3 bright( vec2 uv, out float w ) {
  vec3 c = min( texture2D( tSrc, uv ).rgb, vec3( 40.0 ) );
  float br = max( c.r, max( c.g, c.b ) );
  float soft = clamp( br - uThreshold + uKnee, 0.0, 2.0 * uKnee );
  soft = soft * soft / ( 4.0 * uKnee + 1e-4 );
  c *= max( soft, br - uThreshold ) / max( br, 1e-4 );
  // weight down single hot pixels so they do not flicker
  w = 1.0 / ( 1.0 + dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ) );
  return c * w;
}
void main() {
  float w0, w1, w2, w3;
  vec3 c = bright( vUv + uTexel * vec2( -1.0, -1.0 ), w0 ) + bright( vUv + uTexel * vec2( 1.0, -1.0 ), w1 )
         + bright( vUv + uTexel * vec2( -1.0, 1.0 ), w2 ) + bright( vUv + uTexel * vec2( 1.0, 1.0 ), w3 );
  gl_FragColor = vec4( c / ( w0 + w1 + w2 + w3 ), 1.0 );
}`;

const DOWN_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tSrc;
uniform vec2 uTexel;
void main() {
  // 13-tap filter: stable, no blocky pulses when bright points move
  vec3 a = texture2D( tSrc, vUv + uTexel * vec2( -2.0, -2.0 ) ).rgb, b = texture2D( tSrc, vUv + uTexel * vec2( 0.0, -2.0 ) ).rgb, c = texture2D( tSrc, vUv + uTexel * vec2( 2.0, -2.0 ) ).rgb;
  vec3 d = texture2D( tSrc, vUv + uTexel * vec2( -2.0, 0.0 ) ).rgb, e = texture2D( tSrc, vUv ).rgb, f = texture2D( tSrc, vUv + uTexel * vec2( 2.0, 0.0 ) ).rgb;
  vec3 g = texture2D( tSrc, vUv + uTexel * vec2( -2.0, 2.0 ) ).rgb, h = texture2D( tSrc, vUv + uTexel * vec2( 0.0, 2.0 ) ).rgb, i = texture2D( tSrc, vUv + uTexel * vec2( 2.0, 2.0 ) ).rgb;
  vec3 j = texture2D( tSrc, vUv + uTexel * vec2( -1.0, -1.0 ) ).rgb, k = texture2D( tSrc, vUv + uTexel * vec2( 1.0, -1.0 ) ).rgb;
  vec3 l = texture2D( tSrc, vUv + uTexel * vec2( -1.0, 1.0 ) ).rgb, m = texture2D( tSrc, vUv + uTexel * vec2( 1.0, 1.0 ) ).rgb;
  vec3 o = e * 0.125 + ( a + c + g + i ) * 0.03125 + ( b + d + f + h ) * 0.0625 + ( j + k + l + m ) * 0.125;
  gl_FragColor = vec4( o, 1.0 );
}`;

const UP_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tSrc;     // the smaller, already blurred level
uniform sampler2D tBase;    // this level's down-sample
uniform vec2 uTexel;        // texel of tSrc
uniform float uSpread;
void main() {
  vec3 s = texture2D( tSrc, vUv ).rgb * 4.0;
  s += ( texture2D( tSrc, vUv + uTexel * vec2( -1.0, 0.0 ) ).rgb + texture2D( tSrc, vUv + uTexel * vec2( 1.0, 0.0 ) ).rgb
       + texture2D( tSrc, vUv + uTexel * vec2( 0.0, -1.0 ) ).rgb + texture2D( tSrc, vUv + uTexel * vec2( 0.0, 1.0 ) ).rgb ) * 2.0;
  s += texture2D( tSrc, vUv + uTexel * vec2( -1.0, -1.0 ) ).rgb + texture2D( tSrc, vUv + uTexel * vec2( 1.0, -1.0 ) ).rgb
     + texture2D( tSrc, vUv + uTexel * vec2( -1.0, 1.0 ) ).rgb + texture2D( tSrc, vUv + uTexel * vec2( 1.0, 1.0 ) ).rgb;
  gl_FragColor = vec4( mix( texture2D( tBase, vUv ).rgb, s / 16.0, uSpread ), 1.0 );
}`;

const FINAL_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tScene, tBloom;
uniform float uBloom, uContrast, uSaturation, uVignette;
uniform vec3 uShadowTint, uHighTint;
#ifdef USE_AO
  uniform sampler2D tAO;
  uniform float uAO;
#endif
void main() {
  vec3 c = texture2D( tScene, vUv ).rgb;
  #ifdef USE_AO
    c *= mix( 1.0, texture2D( tAO, vUv ).r, uAO );
  #endif
  c += texture2D( tBloom, vUv ).rgb * uBloom;
  gl_FragColor = vec4( c, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // ---- grade, in display space so it behaves like a film print
  vec3 g = clamp( gl_FragColor.rgb, 0.0, 1.0 );
  g = mix( g, g * g * ( 3.0 - 2.0 * g ), uContrast );
  float l = dot( g, vec3( 0.2126, 0.7152, 0.0722 ) );
  g += uShadowTint * ( 1.0 - l ) * ( 1.0 - l ) * l * 4.0 + uHighTint * l * l;
  g = mix( vec3( l ), g, uSaturation );
  vec2 q = vUv - 0.5;
  g *= 1.0 - uVignette * smoothstep( 0.10, 0.62, dot( q, q ) );
  g += ( fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) - 0.5 ) / 255.0;
  gl_FragColor = vec4( g, 1.0 );
  #ifdef DEBUG_AO
    gl_FragColor = vec4( vec3( texture2D( tAO, vUv ).r ), 1.0 );
  #endif
}`;

export interface PostSettings {
  bloomThreshold: number;
  bloomStrength: number;
  /** 0..1 desaturate / cool the grade (overcast) */
  overcast: number;
  night: number;
}

export interface Post {
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, s: PostSettings): void;
  setSize(w: number, h: number, pr: number): void;
  dispose(): void;
}

export function createPost(renderer: THREE.WebGLRenderer, withAO: boolean, debugAO = false, msaa = 4): Post {
  const samples = Math.min(msaa, renderer.capabilities.maxSamples || 0);
  const sceneRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples, depthBuffer: true, stencilBuffer: false });
  sceneRT.texture.name = 'mm-scene';
  sceneRT.texture.minFilter = sceneRT.texture.magFilter = THREE.LinearFilter;
  sceneRT.texture.generateMipmaps = false;
  if (withAO) {
    const depth = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    depth.minFilter = depth.magFilter = THREE.NearestFilter;
    sceneRT.depthTexture = depth;
  } else {
    // nothing reads the depth afterwards: skip the multisample depth resolve (about a tenth of the GPU frame on integrated graphics)
    sceneRT.resolveDepthBuffer = false;
    sceneRT.resolveStencilBuffer = false;
  }
  const hdr = (name: string) => {
    const rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false });
    rt.texture.name = name; rt.texture.generateMipmaps = false;
    rt.texture.minFilter = rt.texture.magFilter = THREE.LinearFilter;
    return rt;
  };
  const ldr = (name: string) => {
    const rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.UnsignedByteType, depthBuffer: false, stencilBuffer: false });
    rt.texture.name = name; rt.texture.generateMipmaps = false;
    rt.texture.minFilter = rt.texture.magFilter = THREE.LinearFilter;
    return rt;
  };
  const LEVELS = 5;
  const down = Array.from({ length: LEVELS }, (_, i) => hdr(`mm-bloom-d${i}`));
  const up = Array.from({ length: LEVELS - 1 }, (_, i) => hdr(`mm-bloom-u${i}`));
  const aoRT = withAO ? ldr('mm-ao') : null;
  const aoBlurRT = withAO ? ldr('mm-ao-blur') : null;

  const mat = (name: string, frag: string, uniforms: Record<string, THREE.IUniform>, extra: Partial<THREE.ShaderMaterialParameters> = {}) =>
    new THREE.ShaderMaterial({ name, vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false, fog: false, blending: THREE.NoBlending, ...extra });
  const v2 = () => ({ value: new THREE.Vector2() });
  const depthUniforms = { tDepth: { value: sceneRT.depthTexture as THREE.Texture | null }, uNearFar: v2(), uProjInv: v2(), uDepthSize: v2() };

  const aoMat = mat('mm-ao', AO_FRAG, { ...depthUniforms, uTexel: v2(), uRadius: { value: 1.5 }, uProjScale: { value: 1 }, uAspect: { value: 1 } });
  const aoBlurMat = mat('mm-ao-blur', AO_BLUR_FRAG, { ...depthUniforms, tAO: { value: aoRT ? aoRT.texture : null }, uAOTexel: v2() });
  const preMat = mat('mm-bloom-pre', PREFILTER_FRAG, { tSrc: { value: sceneRT.texture }, uTexel: v2(), uThreshold: { value: 1.6 }, uKnee: { value: 0.4 } });
  const downMat = mat('mm-bloom-down', DOWN_FRAG, { tSrc: { value: null }, uTexel: v2() });
  const upMat = mat('mm-bloom-up', UP_FRAG, { tSrc: { value: null }, tBase: { value: null }, uTexel: v2(), uSpread: { value: 0.62 } });
  const finalUniforms: Record<string, THREE.IUniform> = {
    tScene: { value: sceneRT.texture }, tBloom: { value: up[0].texture }, tAO: { value: aoBlurRT ? aoBlurRT.texture : null },
    uBloom: { value: 0.15 }, uAO: { value: 0.8 }, uContrast: { value: 0.1 }, uSaturation: { value: 1.05 }, uVignette: { value: 0.2 },
    uShadowTint: { value: new THREE.Vector3(-0.012, 0.0, 0.016) }, uHighTint: { value: new THREE.Vector3(0.012, 0.004, -0.012) },
  };
  const finalMat = mat('mm-output', FINAL_FRAG, finalUniforms, { toneMapped: true, defines: withAO ? (debugAO ? { USE_AO: 1, DEBUG_AO: 1 } : { USE_AO: 1 }) : {} });
  const quad = new FullScreenQuad(aoMat);
  const pass = (m: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) => { quad.material = m; renderer.setRenderTarget(target); quad.render(renderer); };

  let W = 4, H = 4;
  return {
    setSize(w, h, pr) {
      W = Math.max(2, Math.round(w * pr)); H = Math.max(2, Math.round(h * pr));
      sceneRT.setSize(W, H);
      let lw = W, lh = H;
      for (let i = 0; i < LEVELS; i++) {
        lw = Math.max(2, Math.round(lw / 2)); lh = Math.max(2, Math.round(lh / 2));
        down[i].setSize(lw, lh);
        if (i < LEVELS - 1) up[i].setSize(lw, lh);
      }
      if (aoRT && aoBlurRT) { aoRT.setSize(down[0].width, down[0].height); aoBlurRT.setSize(down[0].width, down[0].height); }
    },
    render(scene, camera, s) {
      const autoClear = renderer.autoClear;
      renderer.autoClear = true;
      renderer.setRenderTarget(sceneRT);
      renderer.render(scene, camera);

      if (aoRT && aoBlurRT) {
        const pe = camera.projectionMatrix.elements;
        depthUniforms.uNearFar.value.set(camera.near, camera.far);
        depthUniforms.uProjInv.value.set(1 / pe[0], 1 / pe[5]);
        depthUniforms.uDepthSize.value.set(W, H);
        aoMat.uniforms.uTexel.value.set(1 / W, 1 / H);
        aoMat.uniforms.uProjScale.value = pe[5] * 0.5;
        aoMat.uniforms.uAspect.value = W / H;
        pass(aoMat, aoRT);
        aoBlurMat.uniforms.uAOTexel.value.set(1 / aoRT.width, 1 / aoRT.height);
        pass(aoBlurMat, aoBlurRT);
      }

      // bloom. Thresholds are in display terms, so undo the exposure that tone mapping will apply later
      const exposure = Math.max(0.05, renderer.toneMappingExposure);
      preMat.uniforms.uThreshold.value = s.bloomThreshold / exposure;
      preMat.uniforms.uKnee.value = (0.25 * s.bloomThreshold) / exposure;
      preMat.uniforms.uTexel.value.set(0.5 / W, 0.5 / H);
      pass(preMat, down[0]);
      for (let i = 1; i < LEVELS; i++) {
        downMat.uniforms.tSrc.value = down[i - 1].texture;
        downMat.uniforms.uTexel.value.set(1 / down[i - 1].width, 1 / down[i - 1].height);
        pass(downMat, down[i]);
      }
      for (let i = LEVELS - 2; i >= 0; i--) {
        const src = i === LEVELS - 2 ? down[LEVELS - 1] : up[i + 1];
        upMat.uniforms.tSrc.value = src.texture;
        upMat.uniforms.tBase.value = down[i].texture;
        upMat.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
        pass(upMat, up[i]);
      }

      finalUniforms.uBloom.value = s.bloomStrength;
      finalUniforms.uSaturation.value = 1.05 - 0.13 * s.overcast;
      finalUniforms.uContrast.value = 0.10 - 0.04 * s.overcast;
      finalUniforms.uVignette.value = 0.18 + 0.08 * s.night;
      pass(finalMat, null);
      renderer.autoClear = autoClear;
    },
    dispose() {
      sceneRT.depthTexture?.dispose(); sceneRT.dispose();
      for (const rt of [...down, ...up]) rt.dispose();
      aoRT?.dispose(); aoBlurRT?.dispose();
      for (const m of [aoMat, aoBlurMat, preMat, downMat, upMat, finalMat]) m.dispose();
      quad.dispose();
    },
  };
}
