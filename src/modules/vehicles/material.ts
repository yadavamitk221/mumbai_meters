// One PBR material drives every vehicle: colour, roughness, metalness, "paint" tint and lamp emission are per-vertex
// attributes (see geo.ts), so a whole vehicle is one draw call and one InstancedMesh per body type.
import * as THREE from 'three';

export interface VehicleUniforms {
  /** x = headlamp emission, y = tail lamp (running) emission, z = brake emission (non-instanced), w = lit signs / interiors */
  uLights: { value: THREE.Vector4 };
  /** x = reverse lamp, y = indicator (blinking), z = wetness, w = grime amount */
  uLights2: { value: THREE.Vector4 };
}

export function makeUniforms(): VehicleUniforms {
  return { uLights: { value: new THREE.Vector4(0, 0, 0, 0) }, uLights2: { value: new THREE.Vector4(0, 0, 0, 0.5) } };
}

const VERT_PARS = /* glsl */ `
attribute vec4 aMat;
#ifdef USE_INSTANCING
attribute float iBrake;
#endif
uniform vec4 uLights;
uniform vec4 uLights2;
varying vec2 vPbr;
varying vec3 vEmis;
varying float vGrime;
#ifdef VEH_FLEET
attribute vec4 aCab;
varying vec4 vCab;
varying vec3 vObjPos;
varying vec3 vObjCam;
varying vec2 vCoat; // x = clear-coat amount, y = 1 when somebody is at the wheel
#endif
`;

const VERT_COLOR = /* glsl */ `
vColor = vec4( color, 1.0 );
vec3 vehTint = vec3( 1.0 );
float vehBrake = uLights.z;
// 1 for the player's own car (whose reversing lamps follow the gearbox), 0 for traffic
float vehOwn = 1.0;
#if defined( USE_INSTANCING ) || defined( USE_BATCHING_COLOR )
  vehOwn = 0.0;
#endif
#ifdef USE_INSTANCING_COLOR
  vehTint = instanceColor.rgb;
#endif
#ifdef USE_INSTANCING
  vehBrake = iBrake;
#endif
#ifdef USE_BATCHING_COLOR
  vec4 vehBC = getBatchingColor( getIndirectIndex( gl_DrawID ) );
  vehTint = vehBC.rgb;
  vehBrake = vehBC.a;
#endif
if ( aMat.x > 1.5 ) {
  // second tint derived from the instance colour (rider shirts, cargo, ...)
  float g = dot( vehTint, vec3( 0.333 ) );
  vColor.rgb *= clamp( mix( vec3( g ), vehTint.brg, 0.75 ) * 1.25 + 0.05, 0.0, 1.0 );
} else if ( aMat.x > 0.5 ) {
  vColor.rgb *= vehTint;
}
vPbr = aMat.yz;
// a negative brake value marks a parked vehicle: nobody at the wheel
float vehDriver = step( -0.5, vehBrake );
vehBrake = max( vehBrake, 0.0 );
vEmis = vec3( 0.0 );
if ( aMat.w > 0.5 ) {
  if ( aMat.w < 1.5 ) vEmis = vec3( 1.0, 0.9, 0.7 ) * uLights.x;
  else if ( aMat.w < 2.5 ) vEmis = vec3( 1.0, 0.045, 0.02 ) * ( uLights.y + vehBrake );
  else if ( aMat.w < 3.5 ) vEmis = color * uLights.w;
  else if ( aMat.w < 4.5 ) vEmis = vec3( 1.0, 0.98, 0.9 ) * uLights2.x * vehOwn;
  else if ( aMat.w < 5.5 ) vEmis = vec3( 1.0, 0.5, 0.05 ) * uLights2.y;
  else vEmis = vec3( 0.8, 0.9, 1.0 ) * 0.28 * uLights.w;
  // parked: everything switched off
  vEmis *= vehDriver;
}
// road grime gathers low on the body
vGrime = ( 1.0 - smoothstep( 0.15, 0.75, position.y ) ) * uLights2.w;
#ifdef VEH_FLEET
  vCab = aCab;
  // lacquer on glossy paint and on glass; none on rubber, cloth, timber
  vCoat.x = aCab.z > 0.0 ? 1.0 : ( aMat.x > 0.5 && aMat.x < 1.5 ? 0.8 * ( 1.0 - smoothstep( 0.32, 0.6, aMat.y ) ) : 0.0 );
  vCoat.y = vehDriver;
#endif
`;

// after <batching_vertex>: the camera in the vehicle's own frame, for the cabin seen through the glass
const VERT_OBJ = /* glsl */ `
#ifdef VEH_FLEET
  vObjPos = position;
  #ifdef USE_BATCHING
    mat4 vehM = batchingMatrix;
  #elif defined( USE_INSTANCING )
    mat4 vehM = instanceMatrix;
  #else
    mat4 vehM = mat4( 1.0 );
  #endif
  vObjCam = ( cameraPosition - vehM[ 3 ].xyz ) * mat3( vehM );
#endif
`;

const FRAG_PARS = /* glsl */ `
varying vec2 vPbr;
varying vec3 vEmis;
varying float vGrime;
#ifdef VEH_FLEET
varying vec4 vCab;
varying vec3 vObjPos;
varying vec3 vObjCam;
varying vec2 vCoat;

float vehBox( vec2 p, vec2 b, float r ) {
  vec2 q = abs( p ) - b + r;
  return length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ) - r;
}

// ray / ellipsoid: distance along the ray, or -1
float vehEll( vec3 ro, vec3 rd, vec3 c, vec3 r ) {
  vec3 o = ( ro - c ) / r, d = rd / r;
  float a = dot( d, d ), b = dot( o, d ), cc = dot( o, o ) - 1.0;
  float h = b * b - a * cc;
  if ( h < 0.0 ) return -1.0;
  return ( -b - sqrt( h ) ) / a;
}

// What is behind a pane of glass: seats, door cards, whoever is driving. Returns albedo in rgb and, in a, how much
// of the far side's daylight comes straight through. All in the vehicle's frame (x left, y up, z forward).
vec4 vehCabin( vec3 ro, vec3 rd, vec4 cab, float driver ) {
  float z0 = cab.x, pitch = cab.y, belt = cab.z, hw = abs( cab.w );
  if ( cab.w < 0.0 ) driver = 0.0; // upper deck
  bool bus = pitch < 0.0;
  float ap = abs( pitch );
  float zFront = z0 + ( bus ? 1.6 : 1.0 ), zBack = bus ? -z0 - 1.2 : z0 - ap - 0.75;
  // where the ray leaves the cabin again (far wall, windscreen or back window)
  float tOut = 1e3;
  if ( abs( rd.x ) > 1e-4 ) tOut = min( tOut, ( sign( rd.x ) * ( hw + 0.03 ) - ro.x ) / rd.x );
  if ( abs( rd.z ) > 1e-4 ) tOut = min( tOut, ( ( rd.z > 0.0 ? zFront : zBack ) - ro.z ) / rd.z );
  float tHit = tOut;
  vec4 res = vec4( 0.0, 0.0, 0.0, 1.0 );
  // below the belt line: door cards, dashboard, parcel shelf
  float yOut = ro.y + rd.y * tOut;
  if ( yOut < belt - 0.02 ) {
    tHit = ( belt - 0.02 - ro.y ) / min( rd.y, -1e-4 );
    res = vec4( 0.03, 0.03, 0.032, 0.0 );
  } else if ( yOut > belt + ( bus ? 1.1 : 0.47 ) ) {
    tHit = ( belt + ( bus ? 1.1 : 0.47 ) - ro.y ) / max( rd.y, 1e-4 );
    res = vec4( 0.16, 0.155, 0.14, 0.0 );
  }
  // seat backs
  if ( abs( rd.z ) > 1e-4 ) {
    float k0 = 0.0;
    if ( bus ) { float q = ( z0 - ro.z ) / ap; k0 = rd.z > 0.0 ? floor( q ) : ceil( q ); }
    for ( int i = 0; i < 3; i ++ ) {
      float k = bus ? ( rd.z > 0.0 ? k0 - float( i ) : k0 + float( i ) ) : float( i );
      if ( ! bus && ( i > 1 || ( i == 1 && ap < 0.01 ) ) ) break;
      float zk = z0 - k * ap;
      if ( bus && ( k < 0.0 || zk < zBack + 0.5 ) ) continue;
      float t = ( zk - ro.z ) / rd.z;
      if ( t < 0.0 || t > tHit ) continue;
      vec3 p = ro + rd * t;
      float ax = abs( p.x ), y = p.y - belt;
      // rounded seat backs with head restraints, as a soft-edged mask
      float sd;
      if ( bus ) sd = vehBox( vec2( ax - ( hw + 0.22 ) * 0.5, y + 0.12 ), vec2( ( hw - 0.3 ) * 0.5, 0.3 ), 0.06 );
      else if ( k < 0.5 ) sd = min( vehBox( vec2( ax - hw * 0.52, y + 0.2 ), vec2( 0.2, 0.32 ), 0.07 ), vehBox( vec2( ax - hw * 0.52, y - 0.25 ), vec2( 0.095, 0.07 ), 0.045 ) );
      else sd = min( vehBox( vec2( ax, y + 0.2 ), vec2( hw - 0.04, 0.29 ), 0.05 ), vehBox( vec2( ax - hw * 0.5, y - 0.12 ), vec2( 0.085, 0.06 ), 0.04 ) );
      float cov = 1.0 - smoothstep( -0.012, 0.012, sd );
      if ( cov > 0.0 ) {
        vec3 seat = vec3( 0.085, 0.08, 0.078 ) * ( 0.7 + 1.2 * clamp( y + 0.12, 0.0, 0.42 ) );
        res = mix( res, vec4( seat, 0.0 ), cov );
        if ( cov > 0.5 ) tHit = t;
      }
    }
  }
  // the driver (right-hand drive)
  if ( driver > 0.5 ) {
    vec3 c = vec3( -hw * ( bus ? 0.62 : 0.5 ), belt + 0.39, z0 + 0.17 );
    float t = vehEll( ro, rd, c, vec3( 0.1, 0.12, 0.11 ) );
    if ( t > 0.0 && t < tHit ) {
      tHit = t;
      float h = ( ro.y + rd.y * t - c.y ) / 0.12;
      res = vec4( h > 0.25 ? vec3( 0.02 ) : vec3( 0.2, 0.125, 0.085 ) * ( 0.8 + 0.3 * h ), 0.0 );
    }
    vec3 cb = c - vec3( 0.0, 0.33, 0.03 );
    t = vehEll( ro, rd, cb, vec3( 0.22, 0.27, 0.14 ) );
    if ( t > 0.0 && t < tHit ) {
      tHit = t;
      float h = ( ro.y + rd.y * t - cb.y ) / 0.27;
      res = vec4( vec3( 0.36, 0.34, 0.29 ) * ( 0.55 + 0.45 * h ), 0.0 );
    }
  }
  return res;
}
#endif
`;

const FRAG_COLOR = /* glsl */ `
#include <color_fragment>
diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.16, 0.14, 0.12 ), vGrime * 0.45 );
float vehGlass = 0.0;
vec3 vehSee = vec3( 0.0 );
#ifdef VEH_FLEET
  if ( vCab.z > 0.0 ) {
    vehGlass = 1.0;
    vec3 vehRd = normalize( vObjPos - vObjCam );
    vec4 cabin = vehCabin( vObjPos, vehRd, vCab, vCoat.y );
    // tinted: the cabin sits behind grey-green glass
    diffuseColor.rgb = cabin.rgb * vec3( 0.6, 0.68, 0.66 ) + vec3( 0.004, 0.006, 0.006 );
    #ifdef ENVMAP_TYPE_PMREM
      vec3 vehWd = transformDirectionByInverseViewMatrix( normalize( - vViewPosition ), viewMatrix );
      vehWd.y = abs( vehWd.y ) * 0.6 + 0.04;
      vehSee = textureLod( envMap, envMapRotation * normalize( vehWd ), roughnessToMip( 0.45 ) ).rgb * vec3( 0.066, 0.078, 0.076 ) * cabin.a;
    #endif
  }
#endif
`;

/** Patch a standard / physical material so it reads the per-vertex material attributes. */
export function patchVehicleMaterial<T extends THREE.MeshStandardMaterial>(mat: T, uniforms: VehicleUniforms, key: string, fleet = false): T {
  mat.vertexColors = true;
  mat.roughness = 1;
  mat.metalness = 1;
  if (fleet) mat.defines = { ...(mat.defines ?? {}), VEH_FLEET: '' };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uLights = uniforms.uLights;
    shader.uniforms.uLights2 = uniforms.uLights2;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <color_vertex>', VERT_COLOR)
      .replace('#include <batching_vertex>', '#include <batching_vertex>\n' + VERT_OBJ);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\n' + FRAG_PARS)
      .replace('#include <color_fragment>', FRAG_COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = vehGlass > 0.5 ? 0.55 : clamp( vPbr.x + vGrime * 0.35, 0.04, 1.0 );')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor = vehGlass > 0.5 ? 0.0 : vPbr.y * ( 1.0 - vGrime * 0.5 );')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vEmis + vehSee;')
      .replace('#include <lights_physical_fragment>', /* glsl */ `#include <lights_physical_fragment>
        #if defined( VEH_FLEET ) && defined( USE_CLEARCOAT )
          material.clearcoat *= vCoat.x * ( 1.0 - vGrime * 0.6 );
          if ( vehGlass > 0.5 ) material.clearcoatRoughness = 0.05;
        #endif`)
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
        #if defined( VEH_FLEET ) && ! defined( USE_CLEARCOAT ) && defined( USE_ENVMAP )
          // no lacquer layer on this quality level: give the glass its sky reflection by hand
          if ( vehGlass > 0.5 ) reflectedLight.indirectSpecular += getIBLRadiance( geometryViewDir, geometryNormal, 0.06 ) * ( 0.05 + 0.95 * pow( 1.0 - saturate( dot( geometryNormal, geometryViewDir ) ), 5.0 ) );
        #endif`);
  };
  mat.customProgramCacheKey = () => 'veh-' + key + (fleet ? '-fleet' : '');
  return mat;
}

/** The shared material of the instanced / batched traffic: lacquered paint and glass where the quality level allows. */
export function makeFleetMaterial(uniforms: VehicleUniforms, coat: boolean): THREE.MeshStandardMaterial {
  const mat = coat ? new THREE.MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: 0.2 }) : new THREE.MeshStandardMaterial();
  return patchVehicleMaterial(mat, uniforms, coat ? 'fleet-coat' : 'fleet', true);
}

/** Additive camera-facing glows for head and tail lamps: one Points draw call for every lamp in the scene. */
export class LampGlows {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private info: Float32Array;
  private geo: THREE.BufferGeometry;
  private n = 0;
  readonly max: number;
  private mat: THREE.ShaderMaterial;

  constructor(max: number) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.info = new Float32Array(max * 4);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aInfo', new THREE.BufferAttribute(this.info, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 }, uGain: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec4 aInfo; // dirX, dirZ, kind (0 head, 1 tail, 2 amber), intensity
        uniform float uScale;
        uniform float uGain;
        varying vec3 vCol;
        void main() {
          vec4 mv = modelViewMatrix * vec4( position, 1.0 );
          vec3 toCam = normalize( cameraPosition - position );
          float facing = smoothstep( -0.05, 0.55, toCam.x * aInfo.x + toCam.z * aInfo.y );
          float dist = -mv.z;
          float k = aInfo.w * facing * uGain;
          vec3 c = aInfo.z < 0.5 ? vec3( 1.0, 0.93, 0.78 ) : aInfo.z < 1.5 ? vec3( 1.0, 0.06, 0.03 ) : vec3( 1.0, 0.55, 0.08 );
          float size = ( aInfo.z < 0.5 ? 0.95 : 0.55 ) * ( 0.6 + 0.4 * aInfo.w );
          // keep distant lamps visible as small points instead of vanishing
          float px = max( size * uScale / max( dist, 0.5 ), 2.5 );
          vCol = c * k * ( 1.0 - smoothstep( 260.0, 420.0, dist ) );
          gl_PointSize = k > 0.01 ? min( px, 220.0 ) : 0.0;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vCol;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = length( d ) * 2.0;
          float a = pow( max( 0.0, 1.0 - r ), 2.6 ) + 0.55 * pow( max( 0.0, 1.0 - r * 3.2 ), 2.0 );
          if ( a < 0.004 ) discard;
          gl_FragColor = vec4( vCol * a, 1.0 );
        }`,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true, transparent: true, fog: false,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 20;
    this.points.visible = false;
  }

  setViewport(heightPx: number, fovDeg: number) { this.mat.uniforms.uScale.value = heightPx / (2 * Math.tan((fovDeg * Math.PI) / 360)); }
  set gain(v: number) { this.mat.uniforms.uGain.value = v; }
  begin() { this.n = 0; }
  /** kind: 0 head, 1 tail, 2 amber */
  add(x: number, y: number, z: number, dx: number, dz: number, kind: number, intensity: number) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.info[i * 4] = dx; this.info[i * 4 + 1] = dz; this.info[i * 4 + 2] = kind; this.info[i * 4 + 3] = intensity;
  }
  end() {
    this.geo.setDrawRange(0, this.n);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aInfo.needsUpdate = true;
    this.points.visible = this.n > 0;
  }
}
