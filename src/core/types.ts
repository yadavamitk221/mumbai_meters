import type * as THREE from 'three';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { City } from './city';
import type { Collision } from './collision';
import type { Signals } from './signals';
import type { Dynamics } from './dynamics';
import type { Input } from './input';
import type { CameraRig } from './camera';

/** A point on the ground plane: [x, z] in metres. +x = east, +z = south. */
export type Vec2 = [number, number];

export type RoadKind = 'trunk' | 'primary' | 'secondary' | 'tertiary' | 'residential' | 'unclassified' | 'living_street' | 'service';
export type Zone = 'seafront' | 'cuffe' | 'nariman' | 'colaba' | 'docks' | 'bazaar' | 'fort' | 'civic';
export type AreaKind = 'park' | 'grass' | 'pitch' | 'playground' | 'stadium' | 'maidan' | 'railway' | 'beach' | 'wood' | 'water';

export interface RoadNode {
  id: number;
  x: number;
  z: number;
  /** ids of every edge touching this node */
  edges: number[];
  /** true when the junction has traffic lights (see ctx.signals) */
  signal: boolean;
}

export interface RoadEdge {
  id: number;
  /** start node id */
  a: number;
  /** end node id */
  b: number;
  /** centre line from node a to node b */
  pts: Vec2[];
  kind: RoadKind;
  /** slip road / ramp */
  link: boolean;
  name: string;
  /** total lanes (both directions when not oneway) */
  lanes: number;
  /** when true traffic only flows a -> b */
  oneway: boolean;
  /** full carriageway width, kerb to kerb, metres */
  width: number;
  bridge: boolean;
  roundabout: boolean;
  /** polyline length in metres */
  len: number;
}

export interface FootPath { kind: 'footway' | 'pedestrian'; name: string; pts: Vec2[] }
export interface Rail { pts: Vec2[]; service: string }

export interface Building {
  id: number;
  name: string;
  /** OSM building=* value: yes, apartments, commercial, hotel, train_station, roof ... */
  kind: string;
  /** amenity / shop / tourism / office hint, may be '' */
  use: string;
  zone: Zone;
  levels: number;
  /** metres */
  height: number;
  /** footprint area m² */
  area: number;
  /** centroid */
  c: Vec2;
  /** '' or a landmark key (gateway, taj, csmt, ...). Landmark buildings are drawn by the landmarks module, NOT the buildings module. */
  landmark: string;
  /** true for the few footprints that still reach into a carriageway (their colliders are clipped to the kerb) */
  intrudes?: boolean;
  /** footprint ring, not closed (last point != first). Winding: positive shoelace area in (x, z). */
  pts: Vec2[];
}

export interface Area { id: number; kind: AreaKind; name: string; sport: string; area: number; c: Vec2; pts: Vec2[] }

export interface CityData {
  meta: { name: string; source: string; halfX: number; halfZ: number; origin: { lat: number; lon: number }; generated: string };
  nodes: RoadNode[];
  edges: RoadEdge[];
  paths: FootPath[];
  rails: Rail[];
  buildings: Building[];
  areas: Area[];
  /** one closed ring covering all land (extends beyond the playable box). Everything outside is sea. */
  land: Vec2[];
  /** coastline polylines clipped near the playable box: [0] = west coast (Back Bay / Marine Drive), [1] = east coast (harbour) */
  coast: Vec2[][];
  /** positions of trees mapped in OpenStreetMap (a hint only, there are very few) */
  trees: Vec2[];
}

export type Quality = 'low' | 'medium' | 'high';

/** Shared environment state. Written by the environment module, read by everyone else. */
export interface EnvState {
  /** true once a module has taken ownership of lighting / sky (otherwise core adds plain fallback lights) */
  managed: boolean;
  /** hours, 0..24 */
  timeOfDay: number;
  /** game hours that pass per real second (0 = frozen) */
  timeScale: number;
  /** unit vector pointing from the ground towards the main light (sun by day, moon by night) */
  sunDir: THREE.Vector3;
  /** 0 = full day, 1 = full night. Street lights, windows and headlights switch on above ~0.5 */
  night: number;
  /** current rain intensity 0..1 */
  rain: number;
  /** how wet surfaces are 0..1 (lags behind rain) */
  wetness: number;
  /** wind direction on the ground plane (unit) and strength 0..1 */
  windX: number;
  windZ: number;
  wind: number;
}

export interface PlayerState {
  /** world position of the player's vehicle (ground contact centre) */
  position: THREE.Vector3;
  /** yaw in radians. forward = (sin h, 0, cos h). h = 0 faces +z (south), h = PI faces north. Increasing h turns LEFT. */
  heading: number;
  /** signed forward speed in m/s */
  speed: number;
  velocity: THREE.Vector3;
  /** the object the camera follows; set by whichever module owns the player vehicle */
  object: THREE.Object3D | null;
  /** set false to ignore driving input (cutscenes, menus) */
  controlsEnabled: boolean;
  /** name of the road the player is on, '' if none */
  roadName: string;
}

export interface GameEvents {
  horn: { x: number; z: number; source: 'player' | 'traffic' };
  crash: { x: number; z: number; impact: number; with: 'building' | 'vehicle' | 'person' | 'prop' };
  nearmiss: { x: number; z: number };
  [key: string]: unknown;
}

export interface EventBus {
  on<K extends keyof GameEvents>(type: K, fn: (e: GameEvents[K]) => void): () => void;
  emit<K extends keyof GameEvents>(type: K, e: GameEvents[K]): void;
}

export interface GameContext {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  /** audio listener attached to the camera. listener.context is the shared AudioContext (suspended until first user gesture). */
  listener: THREE.AudioListener;
  city: City;
  collision: Collision;
  signals: Signals;
  dynamics: Dynamics;
  input: Input;
  cameraRig: CameraRig;
  env: EnvState;
  player: PlayerState;
  events: EventBus;
  quality: Quality;
  /** seconds since start (game clock, stops when paused) */
  time: number;
  /** the world seed; use ctx.rng('my-module') for deterministic random streams */
  seed: number;
  rng(label: string): () => number;
  loaders: { gltf: GLTFLoader; texture: THREE.TextureLoader };
  /** url of a file under public/assets, e.g. ctx.asset('nature/palm.glb') */
  asset(path: string): string;
  /** root element for HUD overlays (pointer-events: none by default) */
  ui: HTMLElement;
  /** names of the modules that were requested for this session */
  active: Set<string>;
  /** other modules' public APIs, by module name (filled as modules finish init) */
  api: Record<string, any>;
  /** replace the final render call (used for post-processing). Pass null to restore the default. */
  setRender(fn: ((dt: number) => void) | null): void;
  /** called with (width, height, pixelRatio) now and on every resize */
  onResize(fn: (w: number, h: number, pr: number) => void): void;
  /** parsed URL query parameters */
  params: URLSearchParams;
  /** while true the simulation is frozen: only modules with `runsWhilePaused` are updated */
  paused: boolean;
}

export interface GameModule {
  name: string;
  /** build meshes, load assets, register colliders. May be async. */
  init(ctx: GameContext): void | Promise<void>;
  /** called every frame, dt in seconds (already clamped to <= 0.05) */
  update?(dt: number, ctx: GameContext): void;
  /** set true to keep receiving update() while ctx.paused (menus, HUD) */
  runsWhilePaused?: boolean;
  /** optional public API other modules can reach through ctx.api[name] */
  api?: Record<string, any>;
  dispose?(): void;
}

/** Vertical layering of flat ground surfaces, metres. Keep to these to avoid z-fighting between modules. */
export const LAYERS = {
  sea: -1.6,
  ground: 0,
  park: 0.03,
  road: 0.06,
  marking: 0.075,
  sidewalk: 0.2,
} as const;
