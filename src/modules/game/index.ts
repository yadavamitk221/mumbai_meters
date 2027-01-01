// Gameplay layer: hail -> pick up -> drive to the destination against the clock -> get paid.
// Depends only on core; uses ctx.api.people / vehicles / environment / landmarks when they exist.
import * as THREE from 'three';
import type { GameContext, GameModule, Vec2 } from '../../core/types';
import { LAYERS } from '../../core/types';
import { closestOnSegment } from '../../core/geom';
import { createHud, createTouchControls, rupees, type Hud } from './hud';
import { createMinimap, type Marker } from './minimap';
import * as L from './lines';

interface Place { name: string; x: number; z: number; node: number }
interface Hail { x: number; z: number; node: number; dest: Place; routeLen: number; born: number; passenger: any; beacon: THREE.Object3D; seed: number }
type Phase = 'cruising' | 'boarding' | 'riding' | 'alighting';

const BASE_FARE = 31, BASE_KM = 1.5, PER_KM = 20.66, WAIT_PER_MIN = 2; // Mumbai kaali-peeli style tariff
const MAX_HAILS = 3;

/** localStorage can throw (blocked cookies, private mode, sandboxed iframes): never let that break the game. */
const store = {
  get(key: string): number { try { return Number(localStorage.getItem(key) || 0) || 0; } catch { return 0; } },
  set(key: string, v: number): void { try { localStorage.setItem(key, String(Math.round(v))); } catch { /* ignore */ } },
};

function cleanName(n: string): string {
  return n.replace(/\s*-\s*[^\x00-\x7f].*$/, '').replace(/;.*$/, '').replace(/\s*\(.*\)\s*$/, '').trim();
}

export default function create(): GameModule {
  let hud: Hud;
  let minimap: ReturnType<typeof createMinimap>;
  let phase: Phase = 'cruising';
  let started = false, paused = false;
  const hails: Hail[] = [];
  let ride: { hail: Hail; fare: number; km: number; wait: number; timeLeft: number; timeTotal: number; comfort: number; nag: number } | null = null;
  let phaseT = 0, spawnT = 2, routeT = 0, mapT = 0;
  let route: Vec2[] | null = null;
  let earned = 0, rides = 0, ratingSum = 0, rated = 0;
  let places: Place[] = [];
  let rng: () => number;
  let destBeacon: THREE.Object3D;
  let beaconGeo: THREE.BufferGeometry, ringGeo: THREE.BufferGeometry;
  const lastPos = new THREE.Vector3();
  const tmp = { t: 0, x: 0, z: 0, d2: 0 };
  const markers: Marker[] = [];
  const beaconMats = new Map<number, THREE.MeshBasicMaterial[]>();

  function makeBeacon(color: number): THREE.Object3D {
    const g = new THREE.Group();
    let mats = beaconMats.get(color);
    if (!mats) {
      const base = { color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false };
      mats = [new THREE.MeshBasicMaterial({ ...base, opacity: 0.32 }), new THREE.MeshBasicMaterial({ ...base, opacity: 0.85 })];
      beaconMats.set(color, mats);
    }
    const beam = new THREE.Mesh(beaconGeo, mats[0]);
    const ring = new THREE.Mesh(ringGeo, mats[1]);
    ring.position.y = 0.12;
    g.add(beam, ring);
    g.userData.ring = ring;
    return g;
  }

  function buildPlaces(ctx: GameContext) {
    const { city } = ctx;
    const seen = new Set<string>();
    const add = (name: string, x: number, z: number) => {
      name = cleanName(name);
      if (!name || name.length < 4 || name.length > 34 || seen.has(name.toLowerCase())) return;
      const hit = city.nearestEdge(x, z, 140, (e) => e.kind !== 'service' && !e.bridge);
      if (!hit || !city.inBounds(hit.x, hit.z, 60)) return;
      seen.add(name.toLowerCase());
      const e = hit.edge;
      const node = hit.d < e.len / 2 ? e.a : e.b;
      places.push({ name, x: hit.x, z: hit.z, node });
    };
    const nice: Record<string, string> = { csmt: 'CSMT Station', bmc: 'BMC Headquarters', museum: 'Prince of Wales Museum', townhall: 'Asiatic Library', gateway: 'Gateway of India', taj: 'Taj Mahal Palace', churchgate: 'Churchgate Station', bse: 'Stock Exchange', gpo: 'GPO', rajabai: 'Rajabai Clock Tower', policehq: 'Police Headquarters', vidhan: 'Vidhan Bhavan', leopold: 'Colaba Causeway', trident: 'Nariman Point' };
    for (const b of city.buildings) if (b.landmark) add(nice[b.landmark] || b.name, b.c[0], b.c[1]);
    add('Flora Fountain', 379, -188);
    add('Marine Drive', -440, -900);
    add('Wankhede Stadium', -300, -800);
    add('Oval Maidan', 170, 110);
    for (const b of city.buildings) {
      if (!b.name || b.landmark) continue;
      if (b.area > 900 || /hotel|cinema|college|hospital|station|church|cathedral|court|gymkhana|school|market|bhavan|house|chambers|mansion/i.test(b.name)) add(b.name, b.c[0], b.c[1]);
    }
  }

  function spawnHail(ctx: GameContext) {
    const { city, player } = ctx;
    let searches = 0;
    for (let tries = 0; tries < 30 && searches < 6; tries++) {
      const e = city.edges[Math.floor(rng() * city.edges.length)];
      if (e.kind === 'service' || e.bridge || e.link || e.len < 40 || city.sidewalkWidth(e) <= 0) continue;
      const ep = city.edgePoint(e, 12 + rng() * (e.len - 24));
      const dPlayer = Math.hypot(ep.x - player.position.x, ep.z - player.position.z);
      if (dPlayer < 90 || dPlayer > 420) continue;
      // taxis stop on the left kerb
      const side = e.oneway || rng() < 0.5 ? 1 : -1;
      const off = (e.width / 2 + 1.0) * side;
      let x = ep.x + ep.dz * off, z = ep.z - ep.dx * off;
      const kerb = ctx.api.people?.findKerbSpot?.(x, z, 12);
      if (kerb) { x = kerb.x; z = kerb.z; }
      if (!city.inBounds(x, z, 50) || !city.isLand(x, z) || city.buildingAt(x, z)) continue;
      if (hails.some((h) => Math.hypot(h.x - x, h.z - z) < 70)) continue;
      const node = e.b;
      // pick a destination with a sensible trip length
      let dest: Place | null = null, routeLen = 0;
      for (let k = 0; k < 8 && !dest; k++) {
        const p = places[Math.floor(rng() * places.length)];
        const crow = Math.hypot(p.x - x, p.z - z);
        if (crow < 450 || crow > 2300) continue;
        searches++;
        const r = city.findPath(node, p.node);
        if (r && r.length > 500 && r.length < 3400) { dest = p; routeLen = r.length; }
      }
      if (!dest) continue;
      const seed = Math.floor(rng() * 1e9);
      const passenger = ctx.api.people?.spawnPassenger?.(x, z, { seed }) ?? null;
      passenger?.setState?.('hailing');
      const beacon = makeBeacon(0xffc21a);
      beacon.position.set(x, 0, z);
      ctx.scene.add(beacon);
      hails.push({ x, z, node, dest, routeLen, born: ctx.time, passenger, beacon, seed });
      return;
    }
  }

  function dropHail(ctx: GameContext, h: Hail, removePassenger: boolean) {
    ctx.scene.remove(h.beacon);
    if (removePassenger) h.passenger?.remove?.();
    const i = hails.indexOf(h);
    if (i >= 0) hails.splice(i, 1);
  }

  function computeRoute(ctx: GameContext, tx: number, tz: number, tnode: number) {
    const { city, player } = ctx;
    const fx = Math.sin(player.heading), fz = Math.cos(player.heading);
    // start from a junction ahead of the taxi when possible
    const hit = city.nearestEdge(player.position.x, player.position.z, 80);
    let start = city.nearestNode(player.position.x, player.position.z).id;
    if (hit) {
      const e = hit.edge;
      const along = hit.dx * fx + hit.dz * fz;
      start = e.oneway || along >= 0 ? e.b : e.a;
    }
    const r = city.findPath(start, tnode);
    const pts: Vec2[] = [[player.position.x, player.position.z]];
    if (r) for (const hop of r.hops) { const p = hop.forward ? hop.edge.pts : hop.edge.pts.slice().reverse(); for (const q of p) pts.push(q); }
    pts.push([tx, tz]);
    route = pts;
  }

  /** Bearing (deg, clockwise, 0 = straight ahead) from the taxi to a point ~55 m further along the route. */
  function routeArrow(ctx: GameContext, tx: number, tz: number): number {
    const p = ctx.player;
    let ax = tx, az = tz;
    if (route && route.length > 2) {
      let best = Infinity, bi = 0, bt = 0;
      for (let i = 1; i < route.length; i++) {
        closestOnSegment(p.position.x, p.position.z, route[i - 1][0], route[i - 1][1], route[i][0], route[i][1], tmp);
        if (tmp.d2 < best) { best = tmp.d2; bi = i; bt = tmp.t; }
      }
      let remain = 55, i = bi;
      let cx = route[bi - 1][0] + (route[bi][0] - route[bi - 1][0]) * bt, cz = route[bi - 1][1] + (route[bi][1] - route[bi - 1][1]) * bt;
      while (i < route.length) {
        const l = Math.hypot(route[i][0] - cx, route[i][1] - cz);
        if (l >= remain) { cx += ((route[i][0] - cx) * remain) / l; cz += ((route[i][1] - cz) * remain) / l; break; }
        remain -= l; cx = route[i][0]; cz = route[i][1]; i++;
      }
      ax = cx; az = cz;
    }
    const want = Math.atan2(ax - p.position.x, az - p.position.z);
    let d = p.heading - want; // positive = target is to the right (heading increases to the left)
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return (d * 180) / Math.PI;
  }

  let clockMinute = -1, clockStr = '';
  function clockText(h: number): string {
    const hh = Math.floor(h) % 24, mm = Math.floor((h % 1) * 60);
    if (hh * 60 + mm !== clockMinute) { clockMinute = hh * 60 + mm; clockStr = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`; } // called every frame
    return clockStr;
  }

  function showTitle(ctx: GameContext) {
    ctx.player.controlsEnabled = false;
    const best = store.get('mm-best');
    const el = hud.overlay(`
      <h1>MUMBAI <span>METER</span></h1>
      <p>One kaali-peeli taxi. All of South Mumbai. Pick up passengers, beat the traffic, keep the meter running.</p>
      <div class="mm-keys">
        <kbd>W A S D</kbd><span>or arrow keys — drive</span>
        <kbd>Space</kbd><span>handbrake</span>
        <kbd>H</kbd><span>horn (you will need it)</span>
        <kbd>C</kbd><span>change camera</span>
        <kbd>N</kbd> <span>time of day &nbsp; <kbd>M</kbd> monsoon &nbsp; <kbd>P</kbd> pause</span>
      </div>
      <p class="mm-touchhint">Use the on-screen buttons: ◀ ▶ to steer, ▲ to accelerate, ▼ to brake and reverse, 📯 for the horn.</p>
      ${best ? `<p>Best shift: <b style="color:#f4c20d">${rupees(best)}</b></p>` : ''}
      <button class="mm-btn">START SHIFT</button>`)!;
    el.querySelector('button')!.addEventListener('click', () => start(ctx));
  }

  function start(ctx: GameContext) {
    started = true;
    hud.overlay(null);
    ctx.player.controlsEnabled = true;
    if (ctx.listener.context.state === 'suspended') ctx.listener.context.resume().catch(() => {});
    hud.toast('Look for passengers waving at the kerb — yellow beacons on the map.', 'Shift started', 5000);
  }

  function togglePause(ctx: GameContext) {
    if (!started) return;
    paused = !paused;
    ctx.paused = paused; // freezes physics, traffic, people and the clock; this module keeps running for the menu
    if (!paused) { hud.overlay(null); return; }
    const env = ctx.api.environment;
    const el = hud.overlay(`
      <h1 style="font-size:34px">PAUSED</h1>
      <p>Earned ${rupees(earned)} from ${rides} ${rides === 1 ? 'ride' : 'rides'}.</p>
      <div>${[['Morning', 8], ['Noon', 12.5], ['Sunset', 18.1], ['Night', 22]].map(([n, h]) => `<button class="mm-btn alt" data-time="${h}">${n}</button>`).join('')}</div>
      <div><button class="mm-btn alt" data-rain="1">Monsoon rain</button><button class="mm-btn alt" data-rain="0">Clear sky</button></div>
      <button class="mm-btn" data-resume="1">RESUME</button>`)!;
    el.addEventListener('click', (ev) => {
      const t = ev.target as HTMLElement;
      if (t.dataset.time) env?.setTime?.(parseFloat(t.dataset.time));
      if (t.dataset.rain) env?.setRain?.(t.dataset.rain === '1' ? 0.85 : 0);
      if (t.dataset.resume) togglePause(ctx);
    });
  }

  return {
    name: 'game',
    runsWhilePaused: true,
    init(ctx) {
      rng = ctx.rng('game');
      hud = createHud(ctx.ui);
      minimap = createMinimap(hud.mapCanvas, ctx);
      buildPlaces(ctx);
      beaconGeo = new THREE.CylinderGeometry(1.5, 1.5, 60, 20, 1, true).translate(0, 30, 0);
      ringGeo = new THREE.RingGeometry(2.1, 2.8, 40).rotateX(-Math.PI / 2);
      destBeacon = makeBeacon(0x39e27a);
      destBeacon.visible = false;
      destBeacon.scale.setScalar(2.2);
      ctx.scene.add(destBeacon);
      lastPos.copy(ctx.player.position);

      const touchDevice = (navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches) || ctx.params.get('touch') === '1';
      if (touchDevice) createTouchControls(hud.root, ctx.input.touch, () => ctx.cameraRig.next(), () => togglePause(ctx), () => ctx.api.vehicles?.recover?.());

      ctx.events.on('crash', (e) => {
        if (!ride || e.impact < 3) return;
        ride.comfort = Math.max(0, ride.comfort - Math.min(1.5, e.impact / 12));
        if (e.impact > 5) hud.toast(L.pick(L.CRASH, rng()), 'Passenger', 2600);
      });

      const test = navigator.webdriver || ctx.params.has('autostart') || ctx.params.has('view') || ctx.params.has('cam') || ctx.params.has('look');
      if (ctx.params.has('view') || ctx.params.has('cam') || ctx.params.has('look') || ctx.params.get('hud') === '0') hud.root.classList.add('mm-hidden');
      if (test) { started = true; ctx.player.controlsEnabled = true; } else showTitle(ctx);

      this.api = {
        state: () => ({ phase, earned, rides, hails: hails.map((h) => ({ x: h.x, z: h.z, dest: h.dest.name })), ride: ride && { dest: ride.hail.dest.name, fare: ride.fare, timeLeft: ride.timeLeft } }),
        places: () => places,
      };
    },

    update(dt, ctx) {
      const { player, input } = ctx;
      hud.update(dt);
      if (input.justPressed('KeyP') || input.justPressed('Escape')) togglePause(ctx);
      if (!started || paused) return;
      const env = ctx.api.environment;
      if (input.justPressed('KeyN')) env?.setTime?.((Math.floor(ctx.env.timeOfDay / 3) * 3 + 3) % 24 + 0.5);
      if (input.justPressed('KeyM')) env?.setRain?.(ctx.env.rain > 0.3 ? 0 : 0.85);

      const px = player.position.x, pz = player.position.z;
      const moved = Math.hypot(px - lastPos.x, pz - lastPos.z);
      lastPos.copy(player.position);
      const speed = Math.abs(player.speed);
      phaseT += dt;

      // ------------------------------------------------ hails
      if (phase === 'cruising') {
        spawnT -= dt;
        if (spawnT <= 0 && hails.length < MAX_HAILS) { spawnHail(ctx); spawnT = hails.length ? 6 + rng() * 6 : 1.5; }
        for (let i = hails.length - 1; i >= 0; i--) {
          const h = hails[i];
          const d = Math.hypot(h.x - px, h.z - pz);
          if (d > 600 || ctx.time - h.born > 110) { dropHail(ctx, h, true); continue; }
          h.passenger?.lookAt?.(px, pz);
          if (d < 8.5 && speed < 1.4) {
            // picked up
            phase = 'boarding'; phaseT = 0;
            player.controlsEnabled = false;
            h.passenger?.setState?.('boarding');
            for (const o of hails.slice()) if (o !== h) dropHail(ctx, o, true);
            ctx.scene.remove(h.beacon);
            hails.length = 0;
            const timeTotal = h.routeLen / 8.2 + 28;
            ride = { hail: h, fare: BASE_FARE, km: 0, wait: 0, timeLeft: timeTotal, timeTotal, comfort: 5, nag: timeTotal * 0.45 };
            hud.toast(L.pick(L.REQUEST, rng()).replace('{dest}', `<b style="color:#f4c20d">${h.dest.name}</b>`), 'Passenger', 4200);
            break;
          }
        }
      } else if (phase === 'boarding') {
        if (phaseT > 6 || (phaseT > 1.2 && (!ride?.hail.passenger || ride.hail.passenger.state === 'riding'))) {
          ride?.hail.passenger?.setState?.('riding');
          phase = 'riding'; phaseT = 0;
          player.controlsEnabled = true;
          const d = ride!.hail.dest;
          destBeacon.position.set(d.x, 0, d.z);
          destBeacon.visible = true;
          routeT = 0;
        }
      } else if (phase === 'riding' && ride) {
        const d = ride.hail.dest;
        ride.km += moved / 1000;
        if (speed < 1) ride.wait += dt;
        ride.fare = BASE_FARE + Math.max(0, ride.km - BASE_KM) * PER_KM + (ride.wait / 60) * WAIT_PER_MIN;
        ride.timeLeft -= dt;
        if (ride.timeLeft < ride.nag && ride.timeLeft > 12) { ride.nag = -1; hud.toast(L.pick(L.HURRY, rng()), 'Passenger', 2600); }
        routeT -= dt;
        if (routeT <= 0) { computeRoute(ctx, d.x, d.z, d.node); routeT = 1.5; }
        const dist = Math.hypot(d.x - px, d.z - pz);
        const arrived = dist < 24 && speed < 1.6;
        const gaveUp = ride.timeLeft < -25 && speed < 3;
        if (arrived || gaveUp) {
          const late = ride.timeLeft < 0;
          let stars = Math.max(1, Math.min(5, Math.round(ride.comfort - (late ? 1.5 : 0))));
          let tip = 0, pay = ride.fare, line: string;
          if (gaveUp) { pay = ride.fare * 0.5; stars = 1; line = L.pick(L.GAVE_UP, rng()); }
          else if (late) { line = L.pick(L.LATE, rng()); }
          else {
            tip = Math.round((10 + 50 * (ride.timeLeft / ride.timeTotal)) * (ride.comfort / 5));
            line = L.pick(stars >= 4 ? L.HAPPY : L.OKAY, rng());
          }
          pay = Math.round(pay + tip);
          earned += pay; rides++; ratingSum += stars; rated++;
          if (earned > store.get('mm-best')) store.set('mm-best', earned);
          hud.toast(`${line}<br><b style="color:#7ddc7a">+${rupees(pay)}</b>${tip ? ` (tip ${rupees(tip)})` : ''} &nbsp; ${'★'.repeat(stars)}`, arrived ? d.name : 'Passenger left', 5200);
          ride.hail.passenger?.setState?.('alighting');
          phase = 'alighting'; phaseT = 0;
          player.controlsEnabled = false;
          destBeacon.visible = false;
          route = null;
        }
      } else if (phase === 'alighting') {
        if (phaseT > 2.2) { phase = 'cruising'; ride = null; player.controlsEnabled = true; spawnT = 1.5; }
      }

      // ------------------------------------------------ beacons
      const pulse = 1 + Math.sin(ctx.time * 4) * 0.12;
      for (const h of hails) (h.beacon.userData.ring as THREE.Object3D).scale.setScalar(pulse);
      if (destBeacon.visible) (destBeacon.userData.ring as THREE.Object3D).scale.setScalar(pulse);

      // ------------------------------------------------ hud
      hud.setSpeed(player.speed * 3.6);
      hud.setRoad(player.roadName);
      hud.setMeter(ride ? ride.fare : 0, ride ? ride.km : 0, !!ride);
      hud.setStats(earned, rides, rated ? ratingSum / rated : 5, clockText(ctx.env.timeOfDay));
      if (phase === 'riding' && ride) {
        const d = ride.hail.dest;
        const dist = Math.hypot(d.x - px, d.z - pz);
        hud.setGoal(`<b>${d.name}</b> · ${dist > 950 ? (dist / 1000).toFixed(1) + ' km' : Math.round(dist / 10) * 10 + ' m'}${dist < 30 ? ' · <b>stop here</b>' : ''}`, ride.timeLeft, routeArrow(ctx, d.x, d.z));
      } else if (phase === 'cruising' && hails.length) {
        let near = hails[0], nd = Infinity;
        for (const h of hails) { const dd = Math.hypot(h.x - px, h.z - pz); if (dd < nd) { nd = dd; near = h; } }
        hud.setGoal(`Passenger waiting · ${Math.round(nd / 10) * 10} m${nd < 14 ? ' · <b>stop beside them</b>' : ''}`, undefined, routeArrow(ctx, near.x, near.z));
      } else hud.setGoal(null);

      mapT -= dt;
      if (mapT <= 0) {
        mapT = 0.05;
        markers.length = 0;
        for (const h of hails) markers.push({ x: h.x, z: h.z, color: '#ffc21a', pulse: true });
        if (phase === 'riding' && ride) markers.push({ x: ride.hail.dest.x, z: ride.hail.dest.z, color: '#39e27a', pulse: true });
        minimap.draw(route, markers, ctx.time);
      }
    },
  };
}
