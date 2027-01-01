// Converts tools/raw/osm.json (Overpass export, ODbL) into public/data/city.json
// World frame: metres, origin at bbox centre, +x = east, +z = south, +y = up.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const raw = JSON.parse(fs.readFileSync(path.join(here, 'raw/osm.json'), 'utf8'));

const BBOX = { s: 18.914, w: 72.818, n: 18.947, e: 72.838 };
const lat0 = (BBOX.s + BBOX.n) / 2;
const lon0 = (BBOX.w + BBOX.e) / 2;
const MX = 111320 * Math.cos((lat0 * Math.PI) / 180);
const MZ = 110574;
const r2 = (v) => Math.round(v * 100) / 100;
const proj = (lat, lon) => [r2((lon - lon0) * MX), r2(-(lat - lat0) * MZ)];
const HALF_X = ((BBOX.e - BBOX.w) / 2) * MX;
const HALF_Z = ((BBOX.n - BBOX.s) / 2) * MZ;
const inside = (p, m = 0) => Math.abs(p[0]) <= HALF_X + m && Math.abs(p[1]) <= HALF_Z + m;

// deterministic rng
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hashRng = (id) => mulberry32((id * 2654435761) >>> 0);

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const polyLen = (pts) => { let l = 0; for (let i = 1; i < pts.length; i++) l += dist(pts[i - 1], pts[i]); return l; };
const signedArea = (pts) => { let s = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
const centroid = (pts) => { let x = 0, z = 0; for (const p of pts) { x += p[0]; z += p[1]; } return [r2(x / pts.length), r2(z / pts.length)]; };
function cleanRing(geom) {
  let pts = geom.map((g) => proj(g.lat, g.lon));
  if (pts.length > 1 && dist(pts[0], pts[pts.length - 1]) < 0.05) pts.pop();
  const out = [];
  for (const p of pts) if (!out.length || dist(out[out.length - 1], p) > 0.15) out.push(p);
  // drop collinear points
  const res = [];
  for (let i = 0; i < out.length; i++) {
    const a = out[(i + out.length - 1) % out.length], b = out[i], c = out[(i + 1) % out.length];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cross) > 0.02 * dist(a, b) * dist(b, c) || out.length <= 4) res.push(b);
  }
  if (res.length < 3) return null;
  if (signedArea(res) < 0) res.reverse(); // normalise winding: positive shoelace area in (x,z)
  return res;
}

// ---------------------------------------------------------------- roads
const DRIVE = {
  trunk: { lanes: 4, lw: 3.4 }, primary: { lanes: 4, lw: 3.4 }, secondary: { lanes: 2, lw: 3.6 },
  tertiary: { lanes: 2, lw: 3.4 }, residential: { lanes: 2, lw: 3.0 }, unclassified: { lanes: 2, lw: 3.0 },
  living_street: { lanes: 1, lw: 4.0 }, service: { lanes: 1, lw: 3.6 },
  trunk_link: { lanes: 1, lw: 4 }, primary_link: { lanes: 1, lw: 4 }, secondary_link: { lanes: 1, lw: 4 }, tertiary_link: { lanes: 1, lw: 4 },
};
const ways = raw.elements.filter((e) => e.type === 'way');
const driveWays = ways.filter((w) => {
  const t = w.tags || {};
  if (!DRIVE[t.highway]) return false;
  if (t.tunnel || t.area === 'yes') return false;
  if (t.access === 'private' || t.access === 'no') return false;
  if (t.highway === 'service' && ['parking_aisle', 'driveway', 'alley'].includes(t.service)) return false;
  return true;
});
const nodeUse = new Map();
for (const w of driveWays) w.nodes.forEach((n, i) => nodeUse.set(n, (nodeUse.get(n) || 0) + (i === 0 || i === w.nodes.length - 1 ? 2 : 1)));

let nodes = []; // {id,x,z,osm}
const nodeIdx = new Map();
const getNode = (osm, p) => {
  if (!nodeIdx.has(osm)) { nodeIdx.set(osm, nodes.length); nodes.push({ id: nodes.length, x: p[0], z: p[1], osm }); }
  return nodeIdx.get(osm);
};
let edges = [];
for (const w of driveWays) {
  const t = w.tags;
  const def = DRIVE[t.highway];
  let oneway = t.oneway === 'yes' || t.oneway === '-1' || t.junction === 'roundabout';
  const reversed = t.oneway === '-1';
  let lanes = parseInt(t.lanes, 10);
  if (!Number.isFinite(lanes) || lanes < 1) {
    lanes = def.lanes;
    if (oneway && ['primary', 'trunk'].includes(t.highway)) lanes = 3;
    if (oneway && ['residential', 'unclassified'].includes(t.highway)) lanes = 1;
  }
  lanes = Math.min(lanes, 5);
  if (!oneway && lanes % 2 === 1 && lanes > 1) lanes += 1; // even lane count for two-way roads
  const width = r2(Math.max(lanes * def.lw + 0.8, oneway ? 4 : 6));
  const pts = w.geometry.map((g) => proj(g.lat, g.lon));
  let cur = null;
  const flush = (endIdx) => {
    if (cur && cur.pts.length > 1) {
      let p = cur.pts, a = cur.a, b = getNode(w.nodes[endIdx], pts[endIdx]);
      if (reversed) { p = p.slice().reverse(); [a, b] = [b, a]; }
      if (a !== b || polyLen(p) > 20)
        edges.push({ a, b, pts: p, kind: t.highway.replace('_link', ''), link: t.highway.endsWith('_link'), name: t.name || '', lanes, oneway, width, bridge: !!t.bridge, roundabout: t.junction === 'roundabout' });
    }
    cur = null;
  };
  for (let i = 0; i < pts.length; i++) {
    const inb = inside(pts[i]);
    if (!inb) { if (cur) flush(i - 1); continue; }
    if (!cur) cur = { a: getNode(w.nodes[i], pts[i]), pts: [pts[i]] };
    else cur.pts.push(pts[i]);
    if (cur.pts.length > 1 && (nodeUse.get(w.nodes[i]) > 1 || i === pts.length - 1)) {
      flush(i);
      cur = { a: getNode(w.nodes[i], pts[i]), pts: [pts[i]] };
    }
  }
  if (cur) flush(pts.length - 1);
}
// keep the largest connected component
{
  const adj = nodes.map(() => []);
  edges.forEach((e, i) => { adj[e.a].push(e.b); adj[e.b].push(e.a); });
  const comp = new Array(nodes.length).fill(-1);
  let best = -1, bestSize = 0, c = 0;
  for (let s = 0; s < nodes.length; s++) {
    if (comp[s] !== -1) continue;
    let size = 0; const st = [s]; comp[s] = c;
    while (st.length) { const n = st.pop(); size++; for (const m of adj[n]) if (comp[m] === -1) { comp[m] = c; st.push(m); } }
    if (size > bestSize) { bestSize = size; best = c; }
    c++;
  }
  edges = edges.filter((e) => comp[e.a] === best);
  const remap = new Map(); const kept = [];
  for (const n of nodes) if (comp[n.id] === best) { remap.set(n.id, kept.length); kept.push({ ...n, id: kept.length }); }
  nodes = kept;
  edges.forEach((e) => { e.a = remap.get(e.a); e.b = remap.get(e.b); });
}
// drop short dead-end service stubs
for (let pass = 0; pass < 3; pass++) {
  const deg = nodes.map(() => 0);
  edges.forEach((e) => { deg[e.a]++; deg[e.b]++; });
  edges = edges.filter((e) => !(e.kind === 'service' && (deg[e.a] === 1 || deg[e.b] === 1) && polyLen(e.pts) < 35));
}
{
  const used = new Set(); edges.forEach((e) => { used.add(e.a); used.add(e.b); });
  const remap = new Map(); const kept = [];
  for (const n of nodes) if (used.has(n.id)) { remap.set(n.id, kept.length); kept.push({ ...n, id: kept.length }); }
  nodes = kept;
  edges.forEach((e) => { e.a = remap.get(e.a); e.b = remap.get(e.b); });
}
edges.forEach((e, i) => { e.id = i; e.len = r2(polyLen(e.pts)); });
nodes.forEach((n) => { n.edges = []; n.signal = false; });
edges.forEach((e) => { nodes[e.a].edges.push(e.id); if (e.b !== e.a) nodes[e.b].edges.push(e.id); });
// traffic signals -> nearest junction
const sigNodes = raw.elements.filter((e) => e.type === 'node' && e.tags && e.tags.highway === 'traffic_signals').map((e) => proj(e.lat, e.lon));
for (const s of sigNodes) {
  let best = null, bd = 45;
  for (const n of nodes) { if (n.edges.length < 3) continue; const d = Math.hypot(n.x - s[0], n.z - s[1]); if (d < bd) { bd = d; best = n; } }
  if (best) best.signal = true;
}
nodes.forEach((n) => delete n.osm);

// footpaths
const paths = ways.filter((w) => w.tags && ['footway', 'pedestrian'].includes(w.tags.highway) && !w.tags.tunnel && !w.tags.bridge && w.tags.area !== 'yes')
  .map((w) => ({ kind: w.tags.highway, name: w.tags.name || '', pts: w.geometry.map((g) => proj(g.lat, g.lon)).filter((p) => inside(p)) }))
  .filter((p) => p.pts.length > 1 && polyLen(p.pts) > 8);

// rails
const rails = ways.filter((w) => w.tags && w.tags.railway === 'rail' && !w.tags.tunnel)
  .map((w) => ({ pts: w.geometry.map((g) => proj(g.lat, g.lon)).filter((p) => inside(p, 30)), service: w.tags.service || '' }))
  .filter((p) => p.pts.length > 1);

// ---------------------------------------------------------------- buildings
const LANDMARKS = [
  ['gateway', /^Gateway of India/i], ['taj', /^Taj Mahal Palace/i], ['csmt', /^Chhatrapati Shivaji Maharaj Terminus$/i],
  ['bmc', /^Municipal Corporation of Greater Mumbai/i], ['museum', /^Chhatrapati Shivaji Maharaj Vastu Sangrahalaya$/i],
  ['churchgate', /^Churchgate railway station$/i], ['bse', /^Bombay Stock Exchange/i], ['townhall', /^Asiatic Society/i],
  ['rajabai', /Rajabai/i], ['highcourt', /Bombay High Court|^High Court/i], ['university', /University of Mumbai|Convocation Hall/i],
  ['gpo', /General Post Office/i], ['regal', /^Regal Cinema/i], ['eros', /^Eros/i], ['oberoi', /^The Oberoi$/i], ['trident', /^Trident/i],
  ['airindia', /^Air India/i], ['ncpa', /^(NCPA|National Centre for the Performing Arts)$/i], ['mantralaya', /^Mantralaya$/i],
  ['vidhan', /Vidhan Bhavan/i], ['rbi', /^Reserve Bank of India/i], ['jehangir', /^Jehangir Art Gallery/i], ['leopold', /Leopold/i],
  ['policehq', /^Maharashtra Police Headquarters/i], ['stthomas', /^St Thomas Cathedral/i], ['express', /^Express Towers/i],
];
const roadPts = [];
edges.forEach((e) => { if (e.name === 'Marine Drive' || /Netaji Subha/i.test(e.name)) e.pts.forEach((p) => roadPts.push(p)); });
const nearMarine = (c) => roadPts.some((p) => dist(p, c) < 95);
function zoneOf(c) {
  const [x, z] = c;
  if (nearMarine(c)) return 'seafront';
  if (z > 650 && x < -250) return 'cuffe';                 // Cuffe Parade towers
  if (z > 150 && z <= 900 && x < -330) return 'nariman';   // Nariman Point business district
  if (z > 900) return 'colaba';
  if (x > 820 && z < 700) return 'docks';
  if (z < -1150) return 'bazaar';                          // Dhobi Talao / Kalbadevi / Marine Lines
  if (x > 80) return 'fort';
  return 'civic';                                          // Churchgate, maidans, university, Mantralaya
}
const HEIGHT_RULE = { seafront: [5, 7], cuffe: [12, 30], nariman: [14, 30], colaba: [3, 6], docks: [1, 3], bazaar: [3, 5], fort: [4, 7], civic: [3, 7] };
const bldSrc = [];
for (const e of raw.elements) {
  const t = e.tags || {};
  if (!t.building) continue;
  if (e.type === 'way' && e.geometry) bldSrc.push({ id: e.id, t, geom: e.geometry });
  if (e.type === 'relation') for (const m of e.members) if (m.role === 'outer' && m.geometry) bldSrc.push({ id: e.id * 10 + 1, t, geom: m.geometry });
}
let buildings = [];
const seen = new Map();
for (const b of bldSrc) {
  const pts = cleanRing(b.geom);
  if (!pts) continue;
  const area = Math.abs(signedArea(pts));
  if (area < 14) continue;
  const c = centroid(pts);
  if (!inside(c, -5)) continue;
  const key = Math.round(c[0] / 2) + ':' + Math.round(c[1] / 2) + ':' + Math.round(area / 20);
  if (seen.has(key)) continue;
  seen.set(key, 1);
  const t = b.t;
  const zone = zoneOf(c);
  const rnd = hashRng(b.id);
  let levels = parseInt(t['building:levels'], 10);
  let height = parseFloat(t.height);
  if (!Number.isFinite(levels) || levels < 1) {
    if (Number.isFinite(height)) levels = Math.max(1, Math.round(height / 3.3));
    else {
      const [lo, hi] = HEIGHT_RULE[zone];
      levels = Math.round(lo + (hi - lo) * Math.pow(rnd(), zone === 'nariman' || zone === 'cuffe' ? 1.6 : 1));
      if (area < 60) levels = Math.min(levels, 2);
      else if (area < 140) levels = Math.min(levels, 4);
      if ((zone === 'nariman' || zone === 'cuffe') && area < 350) levels = Math.min(levels, 6);
      if (['roof', 'shed', 'garage', 'hut', 'kiosk', 'toilets'].includes(t.building)) levels = 1;
    }
  }
  levels = Math.min(levels, 45);
  if (!Number.isFinite(height)) height = levels * (zone === 'fort' || zone === 'civic' ? 3.8 : 3.2) + 1.0;
  let landmark = '';
  if (t.name) for (const [k, re] of LANDMARKS) if (re.test(t.name)) { landmark = k; break; }
  if (t.building === 'clock_tower') landmark = 'rajabai';
  let kind = t.building;
  if (kind === 'train_station' && !landmark && area > 1500) { kind = 'roof'; levels = 1; height = 9; } // platform canopies
  buildings.push({ id: buildings.length, name: t.name || '', kind, use: t.amenity || t.shop || t.tourism || t.office || t.railway || '', zone, levels, height: r2(height), area: Math.round(area), c, landmark, pts });
}

// ---------------------------------------------------------------- fit roads between buildings
// OSM centre lines are imprecise next to footprints: nudge roads away from walls, drop the few service roads that run
// straight through buildings, and narrow whatever still does not fit. Buildings that still poke into a carriageway
// afterwards are flagged (`intrudes`) so the game can clip their colliders.
{
  const CELL = 30, wallGrid = new Map(), bGrid = new Map();
  const gk = (i, j) => (i + 500) * 4096 + (j + 500);
  const put = (g, k, v) => { let a = g.get(k); if (!a) g.set(k, (a = [])); a.push(v); };
  const solid = buildings.filter((b) => b.kind !== 'roof');
  for (const b of solid) {
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    for (let q = 0; q < b.pts.length; q++) {
      const a = b.pts[q], c = b.pts[(q + 1) % b.pts.length];
      x0 = Math.min(x0, a[0]); z0 = Math.min(z0, a[1]); x1 = Math.max(x1, a[0]); z1 = Math.max(z1, a[1]);
      const w = [a[0], a[1], c[0], c[1], b.id];
      for (let i = Math.floor(Math.min(a[0], c[0]) / CELL); i <= Math.floor(Math.max(a[0], c[0]) / CELL); i++)
        for (let j = Math.floor(Math.min(a[1], c[1]) / CELL); j <= Math.floor(Math.max(a[1], c[1]) / CELL); j++) put(wallGrid, gk(i, j), w);
    }
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) put(bGrid, gk(i, j), b);
  }
  const pip = (x, z, pts) => { let ins = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const a = pts[i], b = pts[j]; if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) ins = !ins; } return ins; };
  const insideBuilding = (x, z) => (bGrid.get(gk(Math.floor(x / CELL), Math.floor(z / CELL))) || []).some((b) => pip(x, z, b.pts));
  const nearestWall = (x, z, R) => {
    let best = R, bx = 0, bz = 0, id = -1;
    for (let i = Math.floor((x - R) / CELL); i <= Math.floor((x + R) / CELL); i++)
      for (let j = Math.floor((z - R) / CELL); j <= Math.floor((z + R) / CELL); j++)
        for (const w of wallGrid.get(gk(i, j)) || []) {
          const vx = w[2] - w[0], vz = w[3] - w[1], l2 = vx * vx + vz * vz;
          let t = l2 ? ((x - w[0]) * vx + (z - w[1]) * vz) / l2 : 0; t = Math.max(0, Math.min(1, t));
          const px = w[0] + vx * t, pz = w[1] + vz * t, d = Math.hypot(x - px, z - pz);
          if (d < best) { best = d; bx = px; bz = pz; id = w[4]; }
        }
    return id < 0 ? null : { d: best, x: bx, z: bz, id };
  };
  const densify = (pts, step) => { const out = [pts[0]]; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], k = Math.max(1, Math.ceil(dist(a, b) / step)); for (let s = 1; s <= k; s++) out.push([a[0] + ((b[0] - a[0]) * s) / k, a[1] + ((b[1] - a[1]) * s) / k]); } return out; };

  // 1. roads through buildings
  const before = edges.length;
  edges = edges.filter((e) => !densify(e.pts, 3).some((p) => insideBuilding(p[0], p[1])));
  // keep the largest component and re-index
  {
    const adj = nodes.map(() => []);
    edges.forEach((e) => { adj[e.a].push(e.b); adj[e.b].push(e.a); });
    const comp = new Array(nodes.length).fill(-1); let best = -1, bestSize = 0, c = 0;
    for (let s0 = 0; s0 < nodes.length; s0++) {
      if (comp[s0] !== -1 || !adj[s0].length) continue;
      let size = 0; const st = [s0]; comp[s0] = c;
      while (st.length) { const n = st.pop(); size++; for (const m of adj[n]) if (comp[m] === -1) { comp[m] = c; st.push(m); } }
      if (size > bestSize) { bestSize = size; best = c; }
      c++;
    }
    edges = edges.filter((e) => comp[e.a] === best);
    const remap = new Map(), kept = [];
    for (const n of nodes) if (comp[n.id] === best) { remap.set(n.id, kept.length); kept.push({ ...n, id: kept.length, edges: [] }); }
    nodes = kept;
    edges.forEach((e, i) => { e.a = remap.get(e.a); e.b = remap.get(e.b); e.id = i; nodes[e.a].edges.push(i); if (e.b !== e.a) nodes[e.b].edges.push(i); });
  }
  const dropped = before - edges.length;

  // 2. nudge centre lines away from walls
  const wantOf = (e) => Math.min(e.width / 2, 3.4) + 0.5;
  for (const e of edges) e.pts = densify(e.pts, 9).map((p) => [p[0], p[1]]);
  const nodeWant = nodes.map((n) => Math.max(...n.edges.map((id) => wantOf(edges[id]))));
  const touched = new Set();
  const push = (p, want) => {
    if (insideBuilding(p[0], p[1])) return false;
    const w = nearestWall(p[0], p[1], want);
    if (!w || w.d >= want - 0.02 || w.d < 1e-3) return false;
    const k = ((want - w.d) * 0.5) / w.d;
    p[0] += (p[0] - w.x) * k; p[1] += (p[1] - w.z) * k;
    return true;
  };
  for (let iter = 0; iter < 10; iter++) {
    for (const n of nodes) { const p = [n.x, n.z]; if (push(p, nodeWant[n.id])) { n.x = p[0]; n.z = p[1]; n.edges.forEach((id) => touched.add(id)); } }
    for (const e of edges) {
      const want = wantOf(e);
      for (let i = 1; i < e.pts.length - 1; i++) if (push(e.pts[i], want)) touched.add(e.id);
      e.pts[0] = [nodes[e.a].x, nodes[e.a].z]; e.pts[e.pts.length - 1] = [nodes[e.b].x, nodes[e.b].z];
    }
  }
  // light smoothing of the edges that moved, then drop collinear points again
  for (const e of edges) {
    if (touched.has(e.id)) for (let pass = 0; pass < 2; pass++) {
      const src = e.pts.map((p) => [p[0], p[1]]);
      for (let i = 1; i < src.length - 1; i++) { e.pts[i][0] = src[i][0] * 0.5 + (src[i - 1][0] + src[i + 1][0]) * 0.25; e.pts[i][1] = src[i][1] * 0.5 + (src[i - 1][1] + src[i + 1][1]) * 0.25; }
    }
    const out = [e.pts[0]];
    for (let i = 1; i < e.pts.length - 1; i++) {
      const a = out[out.length - 1], b = e.pts[i], c2 = e.pts[i + 1];
      const cross = Math.abs((b[0] - a[0]) * (c2[1] - b[1]) - (b[1] - a[1]) * (c2[0] - b[0]));
      if (cross > 0.012 * dist(a, b) * dist(b, c2) && dist(a, b) > 0.5) out.push(b);
    }
    out.push(e.pts[e.pts.length - 1]);
    e.pts = out.map((p) => [r2(p[0]), r2(p[1])]);
  }
  nodes.forEach((n) => { n.x = r2(n.x); n.z = r2(n.z); });

  // 3. narrow what still does not fit (never below a sensible minimum for the class of road) ...
  let narrowed = 0;
  const major = new Set(['trunk', 'primary', 'secondary', 'tertiary']);
  for (const e of edges) {
    let clear = 99;
    for (const p of densify(e.pts, 2)) { const w = nearestWall(p[0], p[1], e.width / 2 + 0.4); if (w && w.d < clear) clear = w.d; }
    if (clear < e.width / 2 + 0.25) {
      const floor = e.kind === 'service' ? 3.0 : major.has(e.kind) ? (e.oneway ? (e.lanes >= 2 ? 6.2 : 4.4) : 6.4) : e.oneway ? 3.3 : 4.6;
      const width = r2(Math.max(floor, 2 * (clear - 0.25)));
      if (width < e.width) {
        e.width = width; narrowed++;
        if (e.oneway) e.lanes = Math.max(1, Math.min(e.lanes, Math.floor((width - 0.6) / 2.7)));
        else e.lanes = e.lanes <= 2 ? e.lanes : Math.max(2, 2 * Math.floor((width - 0.6) / 5.6));
      }
    }
    e.len = r2(polyLen(e.pts));
  }
  // 4. ... then set back the (non-landmark) footprints that still reach into a carriageway
  const segGrid = new Map();
  for (const e of edges) for (let i = 1; i < e.pts.length; i++) {
    const a = e.pts[i - 1], c = e.pts[i], sg = [a[0], a[1], c[0], c[1], e.width / 2];
    for (let gi = Math.floor((Math.min(a[0], c[0]) - 12) / CELL); gi <= Math.floor((Math.max(a[0], c[0]) + 12) / CELL); gi++)
      for (let gj = Math.floor((Math.min(a[1], c[1]) - 12) / CELL); gj <= Math.floor((Math.max(a[1], c[1]) + 12) / CELL); gj++) put(segGrid, gk(gi, gj), sg);
  }
  /** deepest intrusion of a point into any carriageway: returns {pen, x, z} of the centre-line point, or null */
  const roadHit = (x, z, margin) => {
    let best = null, bp = 0;
    for (const sg of segGrid.get(gk(Math.floor(x / CELL), Math.floor(z / CELL))) || []) {
      const vx = sg[2] - sg[0], vz = sg[3] - sg[1], l2 = vx * vx + vz * vz;
      let t = l2 ? ((x - sg[0]) * vx + (z - sg[1]) * vz) / l2 : 0; t = Math.max(0, Math.min(1, t));
      const px = sg[0] + vx * t, pz = sg[1] + vz * t, pen = sg[4] + margin - Math.hypot(x - px, z - pz);
      if (pen > bp) { bp = pen; best = { pen, x: px, z: pz, hw: sg[4] + margin }; }
    }
    return best;
  };
  let trimmed = 0, intruding = 0;
  for (const b of buildings) {
    b.intrudes = false;
    if (b.kind === 'roof') continue;
    let ring = densify(b.pts.concat([b.pts[0]]), 2.5).slice(0, -1).map((p) => [p[0], p[1]]);
    if (!ring.some((p) => roadHit(p[0], p[1], 0.2))) continue;
    if (b.landmark || b.kind === 'stadium') { b.intrudes = true; intruding++; continue; }
    for (let iter = 0; iter < 3; iter++) for (const p of ring) {
      const h = roadHit(p[0], p[1], 0.3);
      if (!h) continue;
      const dx = p[0] - h.x, dz = p[1] - h.z, d = Math.hypot(dx, dz);
      if (d < 0.05) continue;
      p[0] = h.x + (dx / d) * h.hw; p[1] = h.z + (dz / d) * h.hw;
    }
    // tidy: drop duplicates and collinear points
    const out = [];
    for (const p of ring) if (!out.length || dist(out[out.length - 1], p) > 0.2) out.push(p);
    if (out.length > 1 && dist(out[0], out[out.length - 1]) < 0.2) out.pop();
    const res = [];
    for (let i = 0; i < out.length; i++) {
      const a = out[(i + out.length - 1) % out.length], m = out[i], c = out[(i + 1) % out.length];
      const cross = (m[0] - a[0]) * (c[1] - m[1]) - (m[1] - a[1]) * (c[0] - m[0]);
      if (Math.abs(cross) > 0.02 * dist(a, m) * dist(m, c)) res.push([r2(m[0]), r2(m[1])]);
    }
    const area = res.length >= 3 ? signedArea(res) : 0;
    if (area < 14 || area < b.area * 0.45) { b.intrudes = true; intruding++; continue; } // trimming would wreck it: leave as is
    b.pts = res; b.area = Math.round(area); b.c = centroid(res); trimmed++;
    if (res.some((p) => roadHit(p[0], p[1], 0.05))) { b.intrudes = true; intruding++; }
  }
  // 5. anything still standing on a carriageway (walls crossing it between vertices) gets flagged too
  {
    const bAt = (x, z) => (bGrid.get(gk(Math.floor(x / CELL), Math.floor(z / CELL))) || []).find((b) => pip(x, z, b.pts));
    for (const e of edges) {
      const samples = densify(e.pts, 1.5);
      for (let i = 0; i < samples.length; i++) {
        const p = samples[i], q = samples[Math.min(samples.length - 1, i + 1)], o = samples[Math.max(0, i - 1)];
        let dx = q[0] - o[0], dz = q[1] - o[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        for (const k of [-0.42, 0, 0.42]) {
          const b = bAt(p[0] + dz * e.width * k, p[1] - dx * e.width * k);
          if (b && b.kind !== 'roof' && !b.intrudes) { b.intrudes = true; intruding++; }
        }
      }
    }
  }
  const intruders = { size: intruding };
  console.log({ roadsThroughBuildingsDropped: dropped, edgesNudged: touched.size, edgesNarrowed: narrowed, buildingsSetBack: trimmed, buildingsStillIntruding: intruders.size });
}

// ---------------------------------------------------------------- areas (green / sports / rail land)
const areas = [];
for (const w of ways) {
  const t = w.tags || {};
  let kind = '';
  if (t.leisure === 'park' || t.leisure === 'garden') kind = 'park';
  else if (t.leisure === 'pitch') kind = 'pitch';
  else if (t.leisure === 'playground') kind = 'playground';
  else if (t.leisure === 'stadium') kind = 'stadium';
  else if (t.landuse === 'grass') kind = 'grass';
  else if (t.landuse === 'recreation_ground') kind = 'maidan';
  else if (t.landuse === 'railway') kind = 'railway';
  else if (t.natural === 'beach') kind = 'beach';
  else if (t.natural === 'wood') kind = 'wood';
  else if (t.natural === 'water') kind = 'water';
  if (!kind || !w.geometry || w.nodes[0] !== w.nodes[w.nodes.length - 1]) continue;
  const pts = cleanRing(w.geometry);
  if (!pts) continue;
  const c = centroid(pts);
  if (!inside(c, 60)) continue;
  areas.push({ id: areas.length, kind, name: t.name || '', sport: t.sport || '', area: Math.round(Math.abs(signedArea(pts))), c, pts });
}

// ---------------------------------------------------------------- coast / land polygon
const coastWays = ways.filter((w) => w.tags && w.tags.natural === 'coastline');
const chains = [];
{
  const pool = coastWays.map((w) => ({ first: w.nodes[0], last: w.nodes[w.nodes.length - 1], pts: w.geometry.map((g) => proj(g.lat, g.lon)) }));
  while (pool.length) {
    let ch = pool.shift();
    let grown = true;
    while (grown) {
      grown = false;
      for (let i = 0; i < pool.length; i++) {
        if (pool[i].first === ch.last) { ch = { first: ch.first, last: pool[i].last, pts: ch.pts.concat(pool[i].pts.slice(1)) }; pool.splice(i, 1); grown = true; break; }
        if (pool[i].last === ch.first) { ch = { first: pool[i].first, last: ch.last, pts: pool[i].pts.concat(ch.pts.slice(1)) }; pool.splice(i, 1); grown = true; break; }
      }
    }
    chains.push(ch.pts);
  }
}
// OSM coastlines keep land on the left. West chain runs N->S, east chain S->N: concatenated they enclose the land.
chains.sort((a, b) => a[0][1] - b[0][1]); // west chain starts in the north (smallest z)
if (chains.length !== 2) console.warn('WARNING: expected 2 coast chains, got', chains.length);
let land = chains.flat();
// east chain ends in the north-east, west chain starts in the north-west: join them well north of the playable box
land = land.concat([[2500, -2300], [2500, -3600], [-1900, -3600], [-1900, -2650], [-1350, -2330]]);
{ // thin out + normalise
  const out = [];
  for (const p of land) if (!out.length || dist(out[out.length - 1], p) > 1.5) out.push(p);
  land = out;
  if (signedArea(land) < 0) land.reverse();
}
const coast = chains.map((c) => c.filter((p) => inside(p, 150)));

// ---------------------------------------------------------------- trees (mapped)
const trees = raw.elements.filter((e) => e.type === 'node' && e.tags && e.tags.natural === 'tree').map((e) => proj(e.lat, e.lon)).filter((p) => inside(p));

const city = {
  meta: {
    name: 'South Mumbai', source: '© OpenStreetMap contributors (ODbL)', bbox: BBOX, origin: { lat: lat0, lon: lon0 },
    halfX: r2(HALF_X), halfZ: r2(HALF_Z), generated: new Date().toISOString().slice(0, 10),
  },
  nodes, edges, paths, rails, buildings, areas, land, coast, trees,
};
const outDir = path.join(here, '../public/data');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'city.json'), JSON.stringify(city));

// ---------------------------------------------------------------- debug svg
{
  const W = 2 * HALF_X + 400, H = 2 * HALF_Z + 400;
  const P = (p) => `${(p[0] + W / 2).toFixed(1)},${(p[1] + H / 2).toFixed(1)}`;
  const poly = (pts, fill, extra = '') => `<polygon points="${pts.map(P).join(' ')}" fill="${fill}" ${extra}/>`;
  const line = (pts, stroke, w) => `<polyline points="${pts.map(P).join(' ')}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const zc = { seafront: '#e8c27a', cuffe: '#9fb4d6', nariman: '#7f9acb', colaba: '#d9a08a', docks: '#9a9a9a', bazaar: '#d4b05c', fort: '#c9a07a', civic: '#b9c0a0' };
  const ac = { park: '#7fb069', grass: '#8fc079', pitch: '#6da85a', maidan: '#9cc47a', stadium: '#b5c99a', playground: '#a7c98a', railway: '#8b8178', beach: '#e6d9a8', wood: '#5f9950', water: '#6aa9d8' };
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W / 2}" height="${H / 2}"><rect width="100%" height="100%" fill="#5b93c4"/>`;
  s += poly(land, '#e9e4d8');
  for (const a of areas) s += poly(a.pts, ac[a.kind] || '#ccc');
  for (const r of rails) s += line(r.pts, '#5a4a3a', 1.5);
  for (const e of edges) s += line(e.pts, '#555', e.width);
  for (const p of paths) s += line(p.pts, '#b98', 1.5);
  for (const b of buildings) s += poly(b.pts, b.landmark ? '#d33' : zc[b.zone], 'stroke="#0004" stroke-width="0.4"');
  for (const n of nodes) if (n.signal) s += `<circle cx="${n.x + W / 2}" cy="${n.z + H / 2}" r="5" fill="#f0f"/>`;
  s += `<rect x="${W / 2 - HALF_X}" y="${H / 2 - HALF_Z}" width="${2 * HALF_X}" height="${2 * HALF_Z}" fill="none" stroke="#f00" stroke-width="3"/>`;
  s += '</svg>';
  fs.writeFileSync(path.join(here, 'raw/debug.svg'), s);
}
const deg = {}; nodes.forEach((n) => { deg[n.edges.length] = (deg[n.edges.length] || 0) + 1; });
const zones = {}; buildings.forEach((b) => { zones[b.zone] = (zones[b.zone] || 0) + 1; });
console.log({
  nodes: nodes.length, edges: edges.length, roadKm: r2(edges.reduce((s, e) => s + e.len, 0) / 1000), signals: nodes.filter((n) => n.signal).length, degree: deg,
  paths: paths.length, rails: rails.length, buildings: buildings.length, zones, areas: areas.length, landPts: land.length, trees: trees.length,
  landmarks: buildings.filter((b) => b.landmark).map((b) => `${b.landmark}:${b.id}`).join(' '),
  sizeKB: Math.round(fs.statSync(path.join(outDir, 'city.json')).size / 1024),
});
