// Plain grey-box stand-in for the whole city. Load it with ?only=debug (optionally plus your own module,
// e.g. ?only=debug,vehicles) to see roads, footprints and the coast before the real modules exist.
// It also drives a box "taxi" when the vehicles module is not loaded, so the chase camera has something to follow.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameContext, GameModule } from './types';
import { LAYERS } from './types';
import { extrudeRing, flatGeometry, ribbonGeometry } from './geom3';
import { clamp } from './geom';

const ZONE_COLOR: Record<string, number> = {
  seafront: 0xe8c27a, cuffe: 0x9fb4d6, nariman: 0x7f9acb, colaba: 0xd9a08a, docks: 0x9a9a9a, bazaar: 0xd4b05c, fort: 0xc9a07a, civic: 0xb9c0a0,
};

export function createDebugWorld(): GameModule {
  let box: THREE.Mesh | null = null;
  return {
    name: 'debug',
    init(ctx: GameContext) {
      const { city, scene } = ctx;
      const has = (n: string) => ctx.active.has(n);

      if (!has('roads')) {
        const land = new THREE.Mesh(flatGeometry(city.data.land, LAYERS.ground), new THREE.MeshStandardMaterial({ color: 0xb9b2a3, roughness: 1 }));
        land.receiveShadow = true;
        scene.add(land);
        const geos = city.edges.map((e) => ribbonGeometry(e.pts, e.width, LAYERS.road));
        const roads = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ color: 0x3a3b3f, roughness: 0.9 }));
        roads.receiveShadow = true;
        scene.add(roads);
      }
      if (!has('nature')) {
        const sea = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2f6f8f, roughness: 0.3 }));
        sea.position.y = LAYERS.sea;
        scene.add(sea);
        const green = city.areas.filter((a) => a.kind !== 'railway' && a.kind !== 'water' && a.kind !== 'stadium').map((a) => flatGeometry(a.pts, LAYERS.park));
        scene.add(new THREE.Mesh(mergeGeometries(green), new THREE.MeshStandardMaterial({ color: 0x5f9a52, roughness: 1 })));
      }
      if (!has('buildings')) {
        const col = new THREE.Color();
        const geos: THREE.BufferGeometry[] = [];
        for (const b of city.buildings) {
          if ((b.landmark || b.kind === 'stadium') && has('landmarks')) continue;
          const g = extrudeRing(b.pts, b.height);
          col.setHex(b.landmark ? 0xcc4444 : ZONE_COLOR[b.zone]);
          const c = new Float32Array(g.attributes.position.count * 3);
          for (let i = 0; i < c.length; i += 3) { c[i] = col.r; c[i + 1] = col.g; c[i + 2] = col.b; }
          g.setAttribute('color', new THREE.BufferAttribute(c, 3));
          g.deleteAttribute('uv');
          geos.push(g);
        }
        const m = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
        m.castShadow = true; m.receiveShadow = true;
        scene.add(m);
      }
      if (!has('vehicles')) {
        box = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.4, 4).translate(0, 0.7, 0), new THREE.MeshStandardMaterial({ color: 0xf4c20d }));
        box.castShadow = true;
        scene.add(box);
        ctx.player.object = box;
      }
    },
    update(dt, ctx) {
      if (!box) return;
      const p = ctx.player, inp = ctx.input;
      if (p.controlsEnabled) {
        p.speed += (inp.throttle * 9 - inp.brake * 14 - p.speed * 0.25) * dt;
        if (inp.handbrake) p.speed *= Math.exp(-4 * dt);
        p.speed = clamp(p.speed, -8, 38);
        p.heading -= inp.steer * dt * 1.6 * clamp(p.speed / 6, -1, 1);
      }
      let x = p.position.x + Math.sin(p.heading) * p.speed * dt, z = p.position.z + Math.cos(p.heading) * p.speed * dt;
      const hit = ctx.collision.resolveCircle(x, z, 1.1);
      if (hit.hit) { x = hit.x; z = hit.z; p.speed *= 0.9; }
      p.position.set(x, LAYERS.road, z);
      box.position.copy(p.position);
      box.rotation.y = p.heading;
    },
  };
}
