import{V as k,M as ne,D as Se,R as ze,a as Me,L as oe,I as be,b as ie,S as De,c as ue,d as ce,B as Te,H as Ae,e as Fe,C as se,P as Ce,f as he,g as Ue,h as Ie,i as Re,j as ke,O as _e,k as Ge,F as me,W as re,l as ve,m as Be,U as Pe,N as Oe,n as Ne,o as Ee,p as Le}from"./index-BuGzWGRo.js";const Z=Math.PI/180,fe=19*Z,ge=12.5,Ve=-1.5*Z,qe=11.7,He=-16*Z;function we(e,s,i){const g=Math.sin(fe),h=Math.cos(fe),r=Math.sin(i),z=Math.cos(i),v=-z*Math.sin(s),c=h*r-g*z*Math.cos(s),d=g*r+h*z*Math.cos(s);return e.set(v,d,-c).normalize()}function je(e,s){return we(e,(s-ge)*15*Z,Ve)}function We(e,s){return we(e,(s-ge-qe)*15*Z,He)}const j=e=>e<0?0:e>1?1:e,I=(e,s,i)=>{const g=j((i-e)/(s-e));return g*g*(3-2*g)},D=(e,s,i)=>e+(s-e)*i,ee=[{e:-18,zenith:[.005,.0075,.019],horizon:[.016,.017,.027],glow:[.016,.017,.027],glowAmt:0,sun:[1,.45,.2],sunI:0,hemiI:.3,envI:1,exposure:1.32},{e:-12,zenith:[.011,.019,.056],horizon:[.032,.036,.075],glow:[.095,.06,.078],glowAmt:.55,sun:[1,.45,.2],sunI:0,hemiI:.29,envI:1,exposure:1.3},{e:-6,zenith:[.032,.056,.16],horizon:[.11,.115,.21],glow:[.5,.22,.14],glowAmt:.75,sun:[1,.45,.2],sunI:0,hemiI:.27,envI:1,exposure:1.24},{e:-2,zenith:[.062,.098,.24],horizon:[.26,.215,.265],glow:[.95,.36,.13],glowAmt:.9,sun:[1,.42,.18],sunI:0,hemiI:.34,envI:1,exposure:1.17},{e:0,zenith:[.085,.132,.3],horizon:[.36,.28,.29],glow:[1.25,.43,.13],glowAmt:1,sun:[1,.44,.19],sunI:.75,hemiI:.4,envI:1,exposure:1.12},{e:3,zenith:[.102,.165,.35],horizon:[.43,.345,.31],glow:[1.2,.54,.18],glowAmt:1,sun:[1,.58,.29],sunI:1.9,hemiI:.46,envI:1,exposure:1.08},{e:8,zenith:[.108,.185,.4],horizon:[.475,.42,.365],glow:[1.15,.64,.24],glowAmt:1,sun:[1,.74,.47],sunI:2.7,hemiI:.52,envI:1,exposure:1.03},{e:16,zenith:[.104,.2,.45],horizon:[.5,.49,.455],glow:[1,.7,.36],glowAmt:.9,sun:[1,.86,.68],sunI:3.1,hemiI:.56,envI:1,exposure:1},{e:32,zenith:[.098,.212,.5],horizon:[.5,.52,.53],glow:[.66,.64,.58],glowAmt:.5,sun:[1,.93,.81],sunI:3.3,hemiI:.56,envI:1,exposure:.95},{e:72,zenith:[.092,.212,.52],horizon:[.5,.53,.55],glow:[.62,.62,.6],glowAmt:.4,sun:[1,.955,.87],sunI:3.4,hemiI:.56,envI:1,exposure:.82}];function Ke(){const e=()=>[0,0,0];return{sunDir:new k(0,1,0),moonDir:new k(0,-1,0),sunElev:45,moonElev:-45,night:0,deepNight:0,zenith:e(),horizon:e(),glow:e(),glowAmt:0,fog:e(),city:e(),cloudLit:e(),cloudShade:e(),cover:.3,sunDisc:e(),moonDisc:e(),stars:0,lightDir:new k(0,1,0),lightColor:e(),lightI:1,isMoon:!1,shadowK:1,hemiSky:e(),hemiGround:e(),hemiI:1,envI:1,exposure:1,fogDensity:4e-4,bloomThreshold:1.6,bloomStrength:.15}}const q=(e,s,i,g)=>(e[0]=s[0]+(i[0]-s[0])*g,e[1]=s[1]+(i[1]-s[1])*g,e[2]=s[2]+(i[2]-s[2])*g,e),O=(e,s,i,g)=>(e[0]=s,e[1]=i,e[2]=g,e),Ze=e=>.2126*e[0]+.7152*e[1]+.0722*e[2],$e=[0,0,0],H=[0,0,0];function Xe(e,s,i,g){je(e.sunDir,s),We(e.moonDir,s);const h=Math.asin(ne.clamp(e.sunDir.y,-1,1))/Z,r=Math.asin(ne.clamp(e.moonDir.y,-1,1))/Z;e.sunElev=h,e.moonElev=r;const z=e.sunDir.x<0?1:0;let v=0;for(;v<ee.length-2&&h>ee[v+1].e;)v++;const c=ee[v],d=ee[v+1],u=I(0,1,j((h-c.e)/(d.e-c.e)));q(e.zenith,c.zenith,d.zenith,u),q(e.horizon,c.horizon,d.horizon,u),q(e.glow,c.glow,d.glow,u),e.glowAmt=D(c.glowAmt,d.glowAmt,u);const m=q($e,c.sun,d.sun,u);let f=D(c.sunI,d.sunI,u),y=D(c.hemiI,d.hemiI,u);if(e.envI=D(c.envI,d.envI,u),e.exposure=D(c.exposure,d.exposure,u),!z){const o=I(14,2,h)*I(-14,-4,h);e.glow[0]=D(e.glow[0],e.glow[0]*.86+.04,o),e.glow[1]=D(e.glow[1],e.glow[1]*1.08+.03,o),e.glow[2]=D(e.glow[2],e.glow[2]*1.5+.05,o)}const n=j(i.overcast);e.night=j(I(8,-6,h)+n*.22*I(-6,10,h)),e.deepNight=I(-5,-15,h);const S=Ze(e.horizon)/.525;if(n>0){const o=.36*S;O(H,o*.93,o*.98,o*1.04),q(e.horizon,e.horizon,H,n*.93),O(H,o*.7,o*.75,o*.82),q(e.zenith,e.zenith,H,n*.95),O(H,o*1.05,o*1.02,o*1),q(e.glow,e.glow,H,n*.9),e.glowAmt*=1-n*.7,f*=1-n*.955,y*=1-n*.17,e.exposure*=1+n*.16}const p=e.deepNight;O(e.city,.074*p,.045*p,.025*p),n>0&&(e.zenith[0]+=.03*p*n,e.zenith[1]+=.019*p*n,e.zenith[2]+=.012*p*n,e.horizon[0]+=.02*p*n,e.horizon[1]+=.012*p*n,e.horizon[2]+=.007*p*n);const A=(.1+.16*I(20,2,h)*I(-8,0,h))*e.glowAmt*(1-n);q(e.fog,e.horizon,e.glow,A);const T=.42*(1-.35*n);e.fog[0]+=e.city[0]*T,e.fog[1]+=e.city[1]*T,e.fog[2]+=e.city[2]*T;const F=I(60,1300,g),_=D(4e-4,21e-5,F);e.fogDensity=_*(1+.25*I(20,0,h))*(1+n*1.1+i.rain*2.3*D(1,.45,F)),e.cover=j(D(i.fairCover,1,I(0,.85,n)));const P=I(-4,6,h),E=f*.17;if(O(e.cloudLit,e.horizon[0]*.45+m[0]*E+e.glow[0]*.3*e.glowAmt*(1-P*.6),e.horizon[1]*.45+Math.pow(m[1],1.5)*E+e.glow[1]*.3*e.glowAmt*(1-P*.6),e.horizon[2]*.45+Math.pow(m[2],1.5)*E+e.glow[2]*.3*e.glowAmt*(1-P*.6)),O(e.cloudShade,D(e.zenith[0],e.horizon[0],.55)*.62,D(e.zenith[1],e.horizon[1],.55)*.64,D(e.zenith[2],e.horizon[2],.55)*.7),n>0){const o=.36*S;O(H,o*.98,o*1,o*1.03),q(e.cloudLit,e.cloudLit,H,n),O(H,o*.5,o*.53,o*.58),q(e.cloudShade,e.cloudShade,H,n)}e.cloudLit[0]+=.026*p,e.cloudLit[1]+=.017*p,e.cloudLit[2]+=.011*p,e.cloudShade[0]+=.011*p,e.cloudShade[1]+=.008*p,e.cloudShade[2]+=.006*p;const N=I(14,0,h),G=D(34,5.5,N)*(1-n)*I(-1.6,-.2,h);O(e.sunDisc,m[0]*G,m[1]*G*D(1,.78,N),m[2]*G*D(1,.55,N));const B=I(-2,5,r),C=B*I(3,-8,h)*(1-n*.97);O(e.moonDisc,1.5*C,1.45*C,1.3*C),e.stars=p*(1-n)*.9;const M=f*I(-1.5,2.5,h),w=.34*B*(.45+.55*I(4,30,r))*I(-4.5,-11,h)*(1-n*.92);M>5e-4||w<=0?(e.isMoon=!1,e.lightDir.copy(e.sunDir),O(e.lightColor,m[0],m[1],m[2]),e.lightI=M):(e.isMoon=!0,e.lightDir.copy(e.moonDir),O(e.lightColor,.56,.68,1),e.lightI=w),e.shadowK=1-.6*n,e.lightDir.y<.075&&(e.lightDir.y=.075,e.lightDir.normalize());const t=.45;O(e.hemiSky,D(e.zenith[0],e.horizon[0],t),D(e.zenith[1],e.horizon[1],t),D(e.zenith[2],e.horizon[2],t));const a=1/Math.max(.05,Math.max(e.hemiSky[0],e.hemiSky[1],e.hemiSky[2]));e.hemiSky[0]*=a,e.hemiSky[1]*=a,e.hemiSky[2]*=a,q(e.hemiSky,e.hemiSky,O(H,1,.97,.92),.5);const l=j(M/3.4);return O(e.hemiGround,D(.3,.46,l)*D(1,m[0],.6),D(.29,.4,l)*D(1,m[1],.6),D(.3,.33,l)*D(1,m[2],.6)),p>0&&(q(e.hemiSky,e.hemiSky,O(H,.62,.66,.86),p),q(e.hemiGround,e.hemiGround,O(H,.66,.52,.38),p)),e.hemiI=y,e.bloomThreshold=D(1.75,1,I(.25,.9,e.night)),e.bloomStrength=D(.16,.34,I(.25,.9,e.night))*(1+i.rain*.35),e}const Qe=`
varying vec3 vDir;
void main() {
  vDir = position;
  // rotation only: the dome is always centred on the camera, and sits on the far plane
  vec4 p = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 );
  gl_Position = p.xyww;
}`,Ye=`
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
}`;function Je(e,s,i){const h=new Uint8Array(262144);for(let n=0;n<256*256;n++){const S=Math.floor(e()*256);h[n*4]=S,h[n*4+1]=S,h[n*4+2]=S,h[n*4+3]=255}const r=new Se(h,256,256,ze);r.wrapS=r.wrapT=Me,r.magFilter=r.minFilter=oe,r.generateMipmaps=!1,r.needsUpdate=!0;const z=()=>({value:new k}),v={uZenith:z(),uHorizon:z(),uGlow:z(),uFog:z(),uGround:z(),uCity:z(),uSunDir:{value:new k(0,1,0)},uMoonDir:{value:new k(0,-1,0)},uSunDisc:z(),uMoonDisc:z(),uCloudLit:z(),uCloudShade:z(),uFlashDir:{value:new k(1,0,0)},uGlowAmt:{value:0},uStars:{value:0},uCover:{value:.3},uOvercast:{value:0},uFlash:{value:0},uEnv:{value:0},uDither:{value:i?1:0},uTime:{value:0},uSunSize:{value:.0105},uCloudOff:{value:new ue},uNoise:{value:r}},c=n=>new ce({name:n?"mm-sky-env":"mm-sky",vertexShader:Qe,fragmentShader:Ye,defines:{CLOUD_OCTAVES:n?3:s,HAZE_K:"30.0"},uniforms:n?{...v,uEnv:{value:1},uDither:{value:0}}:v,side:Te,depthWrite:!1,depthTest:!0,fog:!1,toneMapped:!0}),d=new be(1,4),u=new ie(d,c(!1));u.name="mm-sky",u.frustumCulled=!1,u.renderOrder=1e3,u.matrixAutoUpdate=!1,u.castShadow=!1,u.receiveShadow=!1;const m=new De,f=new ie(d,c(!0));f.frustumCulled=!1,m.add(f);const y=(n,S)=>v[n].value.set(S[0],S[1],S[2]);return{mesh:u,envScene:m,uniforms:v,apply(n,S,p,A){y("uZenith",n.zenith),y("uHorizon",n.horizon),y("uGlow",n.glow),y("uFog",n.fog),y("uCity",n.city),y("uCloudLit",n.cloudLit),y("uCloudShade",n.cloudShade),y("uSunDisc",n.sunDisc),y("uMoonDisc",n.moonDisc),v.uGround.value.set(n.hemiGround[0]*n.hemiI*.3+n.city[0]*.8,n.hemiGround[1]*n.hemiI*.3+n.city[1]*.8,n.hemiGround[2]*n.hemiI*.3+n.city[2]*.8),v.uSunDir.value.copy(n.sunDir),v.uMoonDir.value.copy(n.moonDir),v.uGlowAmt.value=n.glowAmt,v.uStars.value=n.stars,v.uCover.value=n.cover,v.uOvercast.value=S,v.uFlash.value=p,v.uTime.value=A%600,v.uSunSize.value=.0105+.004*Math.max(0,1-Math.max(n.sunElev,0)/12)},dispose(){d.dispose(),u.material.dispose(),f.material.dispose(),r.dispose()}}}let de=!1;function et(){if(de)return;de=!0;const e="shadowmap_pars_fragment",s=he[e],i=") * 0.2;",g=s.indexOf(i);if(g<0)return;const h=`${i}
				{
					vec2 mmEdge = abs( shadowCoord.xy - 0.5 ) * 2.0;
					shadow = mix( shadow, 1.0, smoothstep( 0.78, 0.97, length( mmEdge ) ) );
				}`;he[e]=s.slice(0,g)+h+s.slice(g+i.length)}const Q=new k,te=new k,ae=new k,$=new k,K=new k,tt=new k(0,1,0);function ot(e,s,i,g=0){i&&et();const h=new Ae(16777215,7829367,1);h.name="mm-hemi",e.add(h);const r=new Fe(16777215,3);r.name="mm-sun",e.add(r),e.add(r.target);const z=g||(s==="high"?4096:2048),v=s==="high"?215:175;let c=0,d=1,u=2.2;const m=2600;return i&&(r.castShadow=!0,r.shadow.mapSize.set(z,z),r.shadow.radius=2.2,r.shadow.camera.near=20),{sun:r,hemi:h,apply(f,y){r.color.setRGB(f.lightColor[0],f.lightColor[1],f.lightColor[2]),r.intensity=Math.max(f.lightI,1e-4),h.color.setRGB(f.hemiSky[0],f.hemiSky[1],f.hemiSky[2]),h.groundColor.setRGB(f.hemiGround[0],f.hemiGround[1],f.hemiGround[2]),h.intensity=f.hemiI,i&&(r.shadow.intensity=f.shadowK,d=1+(1-f.shadowK)*3.2,r.shadow.radius=u*d),y>0&&(h.color.lerp(nt,Math.min(1,y)),h.intensity+=y*2.6),i||(r.position.copy(f.lightDir).multiplyScalar(1e3),r.target.position.set(0,0,0)),$.copy(f.lightDir)},fitShadow(f){if(!i)return;f.getWorldDirection(Q);const y=Math.max(f.position.y,1.5),n=Math.min(y/Math.max(-Q.y,.02),5200);let S=Q.x,p=Q.z;const A=Math.hypot(S,p)||1;S/=A,p/=A;const T=n*A,F=Math.max(v,Math.min(2400,n*.8)),_=Math.pow(2,.25);c=Math.min(2400,v*Math.pow(_,Math.ceil(Math.log(F/v)/Math.log(_)-1e-6)));const P=Math.asin(ne.clamp(-Q.y,-1,1)),E=f.fov*Math.PI/360,N=P+E,G=P-E,B=N>.02?ne.clamp(y/Math.tan(N),-c,c*.4):c*.4,C=G>.02?y/Math.tan(G):1/0,M=C-B<c*1.5?(B+C)/2:Math.min(B+c*.55,Math.max(T,c*.55));K.set(f.position.x+S*M,0,f.position.z+p*M),te.crossVectors(tt,$).normalize(),ae.crossVectors($,te).normalize();const w=2*c/z,t=Math.round(K.dot(te)/w)*w,a=Math.round(K.dot(ae)/w)*w,l=K.dot($);K.set(0,0,0).addScaledVector(te,t).addScaledVector(ae,a).addScaledVector($,l),r.target.position.copy(K),r.position.copy(K).addScaledVector($,m),r.target.updateMatrixWorld(),r.updateMatrixWorld();const o=r.shadow.camera,x=m+c*1.1+400;(o.right!==c||o.far!==x)&&(o.left=-c,o.right=c,o.top=c,o.bottom=-c,o.far=x,o.updateProjectionMatrix(),r.shadow.normalBias=w*1.6,r.shadow.bias=-Math.max(.05,w*.5)/(x-o.near),u=w>.5?1.3:2.2,r.shadow.radius=u*d)},shadowRadius:()=>c,dispose(){e.remove(r,r.target,h),r.dispose(),h.dispose()}}}const nt=new se(.82,.88,1);function it(e){const s=new Ce(e);let i=null,g=[],h=-1e9;return{update(r,z,v,c,d=!1){const u=performance.now();if(!d){if(u-h<1400)return!1;let n=g.length!==c.length;for(let S=0;S<c.length&&!n;S++)Math.abs(c[S]-g[S])>=1&&(n=!0);if(!n)return!1}g.length=c.length;for(let n=0;n<c.length;n++)g[n]=c[n];h=u;const m=r.getRenderTarget(),f=r.xr.enabled;r.xr.enabled=!1;const y=s.fromScene(v,0,.1,10,{size:256});return r.xr.enabled=f,r.setRenderTarget(m),z.environment=y.texture,i&&i.dispose(),i=y,!0},dispose(){i&&i.dispose(),s.dispose()}}}const st=`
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
}`,rt=`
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
}`,Y=new k,le=new k,J=new k;function at(e,s){const i=s==="high"?14e3:s==="medium"?8e3:4e3,g=new Ue;g.setAttribute("position",new Ie(new Float32Array([-.5,0,0,.5,0,0,.5,1,0,-.5,1,0]),3)),g.setIndex([0,1,2,0,2,3]);const h=new Float32Array(i*4);for(let u=0;u<i;u++)h[u*4]=e(),h[u*4+1]=e(),h[u*4+2]=e(),h[u*4+3]=(u+.5)/i;g.setAttribute("aDrop",new Re(h,4)),g.instanceCount=i;const r={uCenter:{value:new k},uBox:{value:new k(34,24,34)},uVel:{value:new k(0,-9.5,0)},uRelVel:{value:new k(0,-9.5,0)},uTime:{value:0},uRain:{value:0},uStreak:{value:.05},uWidth:{value:.008},uPixel:{value:.0015},uColor:{value:new se(.7,.75,.8)},uOpacity:{value:.5}},z=new ce({name:"mm-rain",vertexShader:st,fragmentShader:rt,uniforms:r,transparent:!0,depthWrite:!1,depthTest:!0,fog:!1,side:ke,toneMapped:!0}),v=new ie(g,z);v.name="mm-rain",v.frustumCulled=!1,v.renderOrder=2e3,v.visible=!1,v.castShadow=!1,v.receiveShadow=!1;let c=0,d=!0;return{mesh:v,update(u,m,f,y,n,S,p){if(d&&(J.copy(m.position),d=!1),u>1e-4){const A=(m.position.x-J.x)/u,T=(m.position.y-J.y)/u,F=(m.position.z-J.z)/u;A*A+T*T+F*F<70*70?le.lerp(Y.set(A,T,F),Math.min(1,u*8)):le.set(0,0,0)}J.copy(m.position),v.visible=f>.004,v.visible&&(c=(c+u)%900,r.uTime.value=c,r.uRain.value=Math.pow(Math.min(1,f),1.3),r.uVel.value.set(y,-9.8-2.5*f,n),r.uRelVel.value.copy(r.uVel.value).sub(le),m.getWorldDirection(Y),r.uCenter.value.set(m.position.x+Y.x*11,m.position.y+3+Y.y*6,m.position.z+Y.z*11),r.uPixel.value=2*Math.tan(m.fov*Math.PI/360)/Math.max(1,p),r.uColor.value.setRGB(S[0],S[1],S[2]),r.uOpacity.value=.26+.14*f)},dispose(){g.dispose(),z.dispose()}}}const pe={update(){},thunder(){},dispose(){}};function lt(e,s){try{const i=e.context;if(!i||typeof i.createBufferSource!="function")return pe;const g=i.createGain();g.gain.value=1,g.connect(e.getInput());const h=Math.floor(i.sampleRate*3),r=i.createBuffer(2,h,i.sampleRate),z=i.createBuffer(2,h,i.sampleRate);for(let t=0;t<2;t++){const a=r.getChannelData(t),l=z.getChannelData(t);let o=0;for(let b=0;b<h;b++){const U=Math.random()*2-1;a[b]=U,o=(o+.02*U)/1.02,l[b]=o*3.5}const x=Math.floor(i.sampleRate*.05);for(let b=0;b<x;b++){const U=b/x;l[h-x+b]=l[h-x+b]*(1-U)+l[b]*U}}const v=(t,a=1)=>{const l=i.createBufferSource();return l.buffer=t,l.loop=!0,l.playbackRate.value=a,l},c=[],d=i.createGain();d.gain.value=0,d.connect(g);const u=v(r),m=i.createBiquadFilter();m.type="highpass",m.frequency.value=1800;const f=i.createBiquadFilter();f.type="lowpass",f.frequency.value=9500;const y=i.createGain();y.gain.value=.16,u.connect(m).connect(f).connect(y).connect(d);const n=v(r,.83),S=i.createBiquadFilter();S.type="bandpass",S.frequency.value=620,S.Q.value=.45;const p=i.createGain();p.gain.value=.22,n.connect(S).connect(p).connect(d);const A=v(z,1.7),T=i.createBiquadFilter();T.type="bandpass",T.frequency.value=240,T.Q.value=.7;const F=i.createGain();F.gain.value=.35,A.connect(T).connect(F).connect(d),c.push(u,n,A);const _=i.createGain();_.gain.value=0,_.connect(g);const P=v(z,.6),E=i.createBiquadFilter();E.type="lowpass",E.frequency.value=130;const N=i.createGain();N.gain.value=.9,P.connect(E).connect(N).connect(_);const G=v(r,.5),B=i.createBiquadFilter();B.type="bandpass",B.frequency.value=420,B.Q.value=.35;const C=i.createGain();C.gain.value=.035,G.connect(B).connect(C).connect(_),c.push(P,G);for(const t of c)t.start();let M=s()*10,w=!1;return{update(t,a,l){if(w||i.state!=="running")return;M+=t;const o=i.currentTime,x=Math.min(1,Math.max(0,a)),b=1+.12*Math.sin(M*.43)+.07*Math.sin(M*1.31+1.7);d.gain.setTargetAtTime(Math.pow(x,.8)*.5*b,o,.25),f.frequency.setTargetAtTime(5500+4500*x,o,.5);const U=(.055-.02*l)*(1-.4*x)*(1+.15*Math.sin(M*.21));_.gain.setTargetAtTime(U,o,.6)},thunder(t,a){if(!(w||i.state!=="running"))try{const l=i.currentTime+Math.max(0,t),o=3.5+3*s(),x=i.createBufferSource();x.buffer=z,x.loop=!0,x.playbackRate.value=.55+.5*s();const b=i.createBiquadFilter();b.type="lowpass",b.frequency.setValueAtTime(220+900*a,l),b.frequency.exponentialRampToValueAtTime(70,l+o);const U=i.createGain(),V=.55+.9*a;U.gain.setValueAtTime(1e-4,l),U.gain.exponentialRampToValueAtTime(V,l+.04+.12*(1-a));let R=l+.25,L=V;const W=2+Math.floor(s()*3);for(let X=0;X<W;X++)L*=.45+.25*s(),U.gain.exponentialRampToValueAtTime(Math.max(.001,L*.5),R),R+=.25+.5*s(),U.gain.exponentialRampToValueAtTime(Math.max(.001,L),R),R+=.2+.4*s();U.gain.exponentialRampToValueAtTime(1e-4,Math.max(R+.5,l+o)),x.connect(b).connect(U).connect(g),x.start(l,s()*1.5),x.stop(Math.max(R+.6,l+o)+.1),x.onended=()=>{try{x.disconnect(),b.disconnect(),U.disconnect()}catch{}}}catch{}},dispose(){w=!0;try{for(const t of c)t.stop();g.disconnect()}catch{}}}}catch{return pe}}const ut=new _e(-1,1,1,-1,0,1);class ct extends Ge{constructor(){super(),this.setAttribute("position",new me([-1,3,0,-1,-1,0,3,-1,0],3)),this.setAttribute("uv",new me([0,2,0,0,2,0],2))}}const ht=new ct;class mt{constructor(s){this._mesh=new ie(ht,s)}dispose(){this._mesh.geometry.dispose()}render(s){s.render(this._mesh,ut)}get material(){return this._mesh.material}set material(s){this._mesh.material=s}}const vt=`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`,xe=`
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
}`,ft=`
precision highp float;
varying vec2 vUv;
${xe}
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
}`,dt=`
precision highp float;
varying vec2 vUv;
${xe}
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
}`,pt=`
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
}`,gt=`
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
}`,wt=`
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
}`,xt=`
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
}`;function yt(e,s,i=!1,g=4){const h=Math.min(g,e.capabilities.maxSamples||0),r=new re(4,4,{type:ve,samples:h,depthBuffer:!0,stencilBuffer:!1});if(r.texture.name="mm-scene",r.texture.minFilter=r.texture.magFilter=oe,r.texture.generateMipmaps=!1,s){const M=new Be(4,4,Pe);M.minFilter=M.magFilter=Oe,r.depthTexture=M}else r.resolveDepthBuffer=!1,r.resolveStencilBuffer=!1;const z=M=>{const w=new re(2,2,{type:ve,depthBuffer:!1,stencilBuffer:!1});return w.texture.name=M,w.texture.generateMipmaps=!1,w.texture.minFilter=w.texture.magFilter=oe,w},v=M=>{const w=new re(2,2,{type:Ne,depthBuffer:!1,stencilBuffer:!1});return w.texture.name=M,w.texture.generateMipmaps=!1,w.texture.minFilter=w.texture.magFilter=oe,w},c=5,d=Array.from({length:c},(M,w)=>z(`mm-bloom-d${w}`)),u=Array.from({length:c-1},(M,w)=>z(`mm-bloom-u${w}`)),m=s?v("mm-ao"):null,f=s?v("mm-ao-blur"):null,y=(M,w,t,a={})=>new ce({name:M,vertexShader:vt,fragmentShader:w,uniforms:t,depthTest:!1,depthWrite:!1,toneMapped:!1,fog:!1,blending:Ee,...a}),n=()=>({value:new ue}),S={tDepth:{value:r.depthTexture},uNearFar:n(),uProjInv:n(),uDepthSize:n()},p=y("mm-ao",ft,{...S,uTexel:n(),uRadius:{value:1.5},uProjScale:{value:1},uAspect:{value:1}}),A=y("mm-ao-blur",dt,{...S,tAO:{value:m?m.texture:null},uAOTexel:n()}),T=y("mm-bloom-pre",pt,{tSrc:{value:r.texture},uTexel:n(),uThreshold:{value:1.6},uKnee:{value:.4}}),F=y("mm-bloom-down",gt,{tSrc:{value:null},uTexel:n()}),_=y("mm-bloom-up",wt,{tSrc:{value:null},tBase:{value:null},uTexel:n(),uSpread:{value:.62}}),P={tScene:{value:r.texture},tBloom:{value:u[0].texture},tAO:{value:f?f.texture:null},uBloom:{value:.15},uAO:{value:.8},uContrast:{value:.1},uSaturation:{value:1.05},uVignette:{value:.2},uShadowTint:{value:new k(-.012,0,.016)},uHighTint:{value:new k(.012,.004,-.012)}},E=y("mm-output",xt,P,{toneMapped:!0,defines:s?i?{USE_AO:1,DEBUG_AO:1}:{USE_AO:1}:{}}),N=new mt(p),G=(M,w)=>{N.material=M,e.setRenderTarget(w),N.render(e)};let B=4,C=4;return{setSize(M,w,t){B=Math.max(2,Math.round(M*t)),C=Math.max(2,Math.round(w*t)),r.setSize(B,C);let a=B,l=C;for(let o=0;o<c;o++)a=Math.max(2,Math.round(a/2)),l=Math.max(2,Math.round(l/2)),d[o].setSize(a,l),o<c-1&&u[o].setSize(a,l);m&&f&&(m.setSize(d[0].width,d[0].height),f.setSize(d[0].width,d[0].height))},render(M,w,t){const a=e.autoClear;if(e.autoClear=!0,e.setRenderTarget(r),e.render(M,w),m&&f){const o=w.projectionMatrix.elements;S.uNearFar.value.set(w.near,w.far),S.uProjInv.value.set(1/o[0],1/o[5]),S.uDepthSize.value.set(B,C),p.uniforms.uTexel.value.set(1/B,1/C),p.uniforms.uProjScale.value=o[5]*.5,p.uniforms.uAspect.value=B/C,G(p,m),A.uniforms.uAOTexel.value.set(1/m.width,1/m.height),G(A,f)}const l=Math.max(.05,e.toneMappingExposure);T.uniforms.uThreshold.value=t.bloomThreshold/l,T.uniforms.uKnee.value=.25*t.bloomThreshold/l,T.uniforms.uTexel.value.set(.5/B,.5/C),G(T,d[0]);for(let o=1;o<c;o++)F.uniforms.tSrc.value=d[o-1].texture,F.uniforms.uTexel.value.set(1/d[o-1].width,1/d[o-1].height),G(F,d[o]);for(let o=c-2;o>=0;o--){const x=o===c-2?d[c-1]:u[o+1];_.uniforms.tSrc.value=x.texture,_.uniforms.tBase.value=d[o].texture,_.uniforms.uTexel.value.set(1/x.width,1/x.height),G(_,u[o])}P.uBloom.value=t.bloomStrength,P.uSaturation.value=1.05-.13*t.overcast,P.uContrast.value=.1-.04*t.overcast,P.uVignette.value=.18+.08*t.night,G(E,null),e.autoClear=a},dispose(){r.depthTexture?.dispose(),r.dispose();for(const M of[...d,...u])M.dispose();m?.dispose(),f?.dispose();for(const M of[p,A,T,F,_,E])M.dispose();N.dispose()}}}function Mt(){const e=Ke(),s={overcast:0,rain:0,fairCover:.3};let i=null,g=null,h=null,r=null,z=null,v=null,c=null,d=null,u=null,m=0,f=720,y=!0,n=0;const S=new ue;let p=0,A=6;const T=[];let F=Math.random;const _=[.7,.7,.7];function P(t,a,l){const o=a.env;o.rain=j(Number.isFinite(o.rain)?o.rain:0);const x=o.rain,b=I(0,.45,x);if(l)s.rain=x,s.overcast=b,o.wetness=j(Math.max(Number.isFinite(o.wetness)?o.wetness:0,x));else{const R=ye=>1-Math.exp(-t/ye);s.overcast+=(b-s.overcast)*R(b>s.overcast?5:22);const L=b>.001?j(s.overcast/b):1,W=x*(x<s.rain?1:I(.45,.95,L));s.rain+=(W-s.rain)*R(W>s.rain?3:5),s.rain<.002&&x===0&&(s.rain=0);const X=Math.min(1,s.rain*1.25);o.wetness+=(X-o.wetness)*R(X>o.wetness?6:70+50*e.night),o.wetness=j(o.wetness)}s.fairCover=.3+.1*Math.sin(m*.011+1.3)+.05*Math.sin(m*.037);const U=n+.32*Math.sin(m*.047)+.12*Math.sin(m*.131+1.1);o.windX=Math.cos(U),o.windZ=Math.sin(U);const V=Math.max(0,Math.sin(m*.29+.6)*Math.sin(m*.113))*(.1+.22*s.rain);o.wind=j(.26+.07*Math.sin(m*.071+2)+.42*s.rain+V)}function E(t,a){p*=Math.exp(-t*11);for(let l=T.length-1;l>=0;l--)m>=T[l].at&&(p=Math.max(p,T[l].amp),T.splice(l,1));if(p<.002&&(p=0),s.rain<.55){A=Math.max(A,4);return}A-=t,!(A>0)&&(A=(7+20*F())/(.4+s.rain),N(a,.5+3.8*F()))}function N(t,a){const l=j(1-(a-.5)/3.8),o=F()*Math.PI*2,x=.3+.7*l;let b=m;const U=2+Math.floor(F()*3);for(let L=0;L<U;L++)T.push({at:b,amp:x*(L===0?1:.35+.65*F())}),b+=.05+.13*F();i.uniforms.uFlashDir.value.set(Math.sin(o),0,Math.cos(o));const V=.5+a*1.7;z?.thunder(V,l);const R={azimuth:o,distance:a*1e3,closeness:l,thunderDelay:V};t.events.emit("lightning",R)}function G(t){const a=Xe(e,t.env.timeOfDay,s,t.camera.position.y);t.env.sunDir.copy(a.lightDir),t.env.night=a.night,i.apply(a,s.overcast,p,m),i.uniforms.uCloudOff.value.copy(S),g.apply(a,p),c.color.setRGB(a.fog[0],a.fog[1],a.fog[2]),p>0&&c.color.lerp(St,Math.min(.5,p*.35)),c.density=a.fogDensity,d.setRGB(a.zenith[0]*.7+a.horizon[0]*.3,a.zenith[1]*.7+a.horizon[1]*.3,a.zenith[2]*.7+a.horizon[2]*.3),t.renderer.toneMappingExposure=a.exposure,t.scene.environmentIntensity=a.envI*.48;const l=a.deepNight;_[0]=a.fog[0]*1.35+a.hemiSky[0]*a.hemiI*.1+.085*l+p*.6,_[1]=a.fog[1]*1.35+a.hemiSky[1]*a.hemiI*.1+.07*l+p*.65,_[2]=a.fog[2]*1.35+a.hemiSky[2]*a.hemiI*.1+.055*l+p*.75}function B(t,a){const l=a.camera;l.updateMatrixWorld(),g.fitShadow(l);const o=2+9*a.env.wind;r.update(t,l,s.rain,a.env.windX*o,a.env.windZ*o,_,f),h.update(a.renderer,a.scene,i.envScene,M(),y)&&(y=!1)}const C=[0,0,0,0,0];function M(){return C[0]=e.sunElev/1.2,C[1]=s.overcast/.06,C[2]=e.cover/.07,C[3]=e.isMoon?10:0,C[4]=e.moonElev/5*e.deepNight,C}const w={setTime(t){!u||!Number.isFinite(t)||(u.env.timeOfDay=(t%24+24)%24,y=!0,i&&G(u))},setTimeScale(t){u&&Number.isFinite(t)&&(u.env.timeScale=Math.max(0,t))},setRain(t,a=!1){!u||!Number.isFinite(t)||(u.env.rain=j(t),a&&(P(0,u,!0),y=!0,i&&G(u)))},lightning(t=1.5){u&&i&&N(u,Math.max(.5,t))},getState(){const t=u.env;return{timeOfDay:t.timeOfDay,timeScale:t.timeScale,night:t.night,rain:t.rain,rainVisible:s.rain,overcast:s.overcast,wetness:t.wetness,wind:t.wind,windX:t.windX,windZ:t.windZ,sunElevation:e.sunElev,moonElevation:e.moonElev,lightIsMoon:e.isMoon,lightIntensity:e.lightI,exposure:e.exposure,fogDensity:e.fogDensity,visibility:Math.sqrt(3)/Math.max(1e-6,e.fogDensity),shadowRadius:g?g.shadowRadius():0,flash:p}}};return{name:"environment",api:w,init(t){u=t;const{scene:a,renderer:l,quality:o,env:x}=t;x.managed=!0,x.timeOfDay=Number.isFinite(x.timeOfDay)?(x.timeOfDay%24+24)%24:16.5,Number.isFinite(x.timeScale)||(x.timeScale=0),F=t.rng("environment-lightning"),n=Math.atan2(x.windZ,x.windX),Number.isFinite(n)||(n=Math.atan2(-.55,.83));const b=o!=="low"&&l.shadowMap.enabled;i=Je(t.rng("environment-sky"),o==="low"?3:5,o==="low"),a.add(i.mesh);const U=R=>{const L=parseInt(t.params.get(R)||"",10);return Number.isFinite(L)?L:-1};g=ot(a,o,b,Math.max(0,U("smap"))),h=it(l),r=at(t.rng("environment-rain"),o),a.add(r.mesh),c=new Le(12106944,4e-4),a.fog=c,d=new se(12106944),a.background=d,z=lt(t.listener,t.rng("environment-audio")),P(0,t,!0),G(t);try{h.update(l,a,i.envScene,M(),!0)&&(y=!1)}catch(R){console.warn("[environment] early sky capture failed",R)}if(o!=="low")try{v=yt(l,o==="high",t.params.get("envdebug")==="ao",U("msaa")>=0?U("msaa"):4)}catch(R){console.warn("[environment] post-processing unavailable, falling back to a plain render",R),v=null}t.onResize((R,L,W)=>{f=L*W,v?.setSize(R,L,W)});const V={bloomThreshold:1.6,bloomStrength:.15,overcast:0,night:0};t.setRender(R=>{B(R,t),v?(V.bloomThreshold=e.bloomThreshold,V.bloomStrength=e.bloomStrength,V.overcast=s.overcast,V.night=e.night,v.render(a,t.camera,V)):(l.setRenderTarget(null),l.render(a,t.camera))})},update(t,a){m+=t;const l=a.env;a.params.get("debug")==="1"&&(a.input.justPressed("KeyT")&&w.setTime(l.timeOfDay+1),a.input.justPressed("KeyY")&&w.setRain(l.rain>.05?0:.9)),l.timeScale>0&&(l.timeOfDay=(l.timeOfDay+l.timeScale*t)%24),P(t,a,!1);const o=.0035+.02*l.wind;S.x-=l.windX*o*t,S.y-=l.windZ*o*t,E(t,a),G(a),z?.update(t,s.rain,e.night)},dispose(){if(!u)return;const{scene:t}=u;u.setRender(null),i&&(t.remove(i.mesh),i.dispose()),r&&(t.remove(r.mesh),r.dispose()),g?.dispose(),h?.dispose(),v?.dispose(),z?.dispose(),t.fog===c&&(t.fog=null),t.background===d&&(t.background=null),t.environment=null,u.env.managed=!1}}}const St=new se(.55,.6,.72);export{Mt as default};
