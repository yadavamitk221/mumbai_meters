// Every vehicle type in traffic: its model, size, behaviour class, lamp positions and colour palette.
import type { DynKind } from '../../core/dynamics';
import type { Geo } from './geo';
import { buildHatch, buildSedan, buildSuv, buildTaxi } from './cars';
import { buildBicycle, buildDelivery, buildDoubleDecker, buildHandcart, buildMoto, buildScooter, buildSingleDecker, buildTempo, buildTruck } from './others';

export type VehClass = 'car' | 'bus' | 'truck' | 'bike' | 'cycle' | 'cart';

export interface VehType {
  name: string;
  /** detail: 2 = close to the camera, 1 = middle distance, 0 = far away */
  build: (detail: number) => Geo;
  len: number;
  wid: number;
  hgt: number;
  kind: DynKind;
  cls: VehClass;
  mass: number;
  /** share of moving traffic (0 = parked only) */
  weight: number;
  /** cruise speed multiplier and acceleration, m/s² */
  pace: number;
  accel: number;
  /** headlamp half spacing (0 = single lamp), height and distance ahead of centre; tail lamps likewise */
  lamp: [number, number, number];
  tail: [number, number, number];
  colors: number[];
  shadow: boolean;
  /** distance from the model origin back to the centre of the footprint (models are centred unless noted) */
  zOff?: number;
}

const CAR_COLORS = [0xe9e9e6, 0xe9e9e6, 0xf2f2ef, 0xc3c6c9, 0xb4b7ba, 0x8e9196, 0x6b6e73, 0x4a4c50, 0x1e1f22, 0x8f1d1a, 0x7c1a1c, 0x27406b, 0x5b4636, 0xb9a98c];
const TAXI_COLORS = [0xffffff, 0xf0f0f0, 0xe0e0e0, 0xd0cdc6, 0xfff6e0];
const BIKE_COLORS = [0x1b1c1f, 0x1b1c1f, 0x8f1d1a, 0x27406b, 0x9a9da1, 0xd8d8d4, 0x2f5a3a, 0x6a2a4a, 0xb4571e];
const BUS_COLORS = [0xa8201c, 0x9c1c1a, 0xb22622, 0x941a18];
const TEMPO_COLORS = [0xd8d4c4, 0xcfa21a, 0x3f6e8c, 0x5d7a4a, 0xe4e2dc];
const TRUCK_COLORS = [0xc9751f, 0xd8d4c4, 0x7a2a1e, 0x34608a, 0xb88f1e];
const DELIVERY_COLORS = [0xc8321f, 0xd9601a, 0xc8321f, 0x2f7a3c];

export const TYPES: VehType[] = [
  { name: 'taxi', build: buildTaxi, len: 4.06, wid: 1.6, hgt: 1.45, kind: 'car', cls: 'car', mass: 950, weight: 24, pace: 1.0, accel: 2.4, lamp: [0.55, 0.7, 2.0], tail: [0.6, 0.74, 2.0], colors: TAXI_COLORS, shadow: true },
  { name: 'hatch', build: buildHatch, len: 3.6, wid: 1.53, hgt: 1.52, kind: 'car', cls: 'car', mass: 900, weight: 14, pace: 1.05, accel: 2.8, lamp: [0.5, 0.65, 1.78], tail: [0.58, 0.86, 1.8], colors: CAR_COLORS, shadow: true },
  { name: 'sedan', build: buildSedan, len: 4.24, wid: 1.64, hgt: 1.48, kind: 'car', cls: 'car', mass: 1100, weight: 9, pace: 1.08, accel: 2.8, lamp: [0.52, 0.63, 2.1], tail: [0.55, 0.82, 2.12], colors: CAR_COLORS, shadow: true },
  { name: 'suv', build: buildSuv, len: 4.3, wid: 1.76, hgt: 1.7, kind: 'car', cls: 'car', mass: 1500, weight: 9, pace: 1.08, accel: 2.6, lamp: [0.56, 0.84, 2.13], tail: [0.62, 0.98, 2.15], colors: CAR_COLORS, shadow: true },
  { name: 'bus', build: buildSingleDecker, len: 10.4, wid: 2.5, hgt: 3.1, kind: 'bus', cls: 'bus', mass: 9000, weight: 5, pace: 0.82, accel: 1.3, lamp: [0.85, 0.86, 5.2], tail: [0.97, 1.0, 5.2], colors: BUS_COLORS, shadow: true },
  { name: 'ddbus', build: buildDoubleDecker, len: 9.6, wid: 2.5, hgt: 4.35, kind: 'bus', cls: 'bus', mass: 11000, weight: 2.2, pace: 0.76, accel: 1.1, lamp: [0.85, 0.86, 4.8], tail: [0.97, 1.0, 4.8], colors: BUS_COLORS, shadow: true },
  { name: 'scooter', build: (d) => buildScooter(true, d), len: 1.85, wid: 0.7, hgt: 1.6, kind: 'bike', cls: 'bike', mass: 190, weight: 10, pace: 1.0, accel: 3.0, lamp: [0, 0.93, 0.52], tail: [0, 0.6, 0.97], colors: BIKE_COLORS, shadow: false },
  { name: 'moto', build: (d) => buildMoto(1, d), len: 2.0, wid: 0.72, hgt: 1.65, kind: 'bike', cls: 'bike', mass: 210, weight: 9, pace: 1.1, accel: 3.4, lamp: [0, 0.93, 0.54], tail: [0, 0.7, 1.0], colors: BIKE_COLORS, shadow: false },
  { name: 'moto2', build: (d) => buildMoto(2, d), len: 2.0, wid: 0.72, hgt: 1.65, kind: 'bike', cls: 'bike', mass: 270, weight: 5, pace: 1.0, accel: 2.8, lamp: [0, 0.93, 0.54], tail: [0, 0.7, 1.0], colors: BIKE_COLORS, shadow: false },
  { name: 'delivery', build: buildDelivery, len: 1.9, wid: 0.7, hgt: 1.6, kind: 'bike', cls: 'bike', mass: 200, weight: 4, pace: 1.12, accel: 3.2, lamp: [0, 0.93, 0.52], tail: [0, 0.6, 0.97], colors: DELIVERY_COLORS, shadow: false },
  { name: 'tempo', build: buildTempo, len: 3.45, wid: 1.46, hgt: 1.76, kind: 'car', cls: 'truck', mass: 800, weight: 3, pace: 0.8, accel: 1.6, lamp: [0, 0.78, 1.6], tail: [0.55, 0.7, 1.83], colors: TEMPO_COLORS, shadow: true },
  { name: 'truck', build: buildTruck, len: 5.25, wid: 2.0, hgt: 2.25, kind: 'car', cls: 'truck', mass: 3500, weight: 3, pace: 0.85, accel: 1.4, lamp: [0.63, 0.98, 2.58], tail: [0.76, 1.0, 2.63], colors: TRUCK_COLORS, shadow: true },
  { name: 'bicycle', build: buildBicycle, len: 1.8, wid: 0.6, hgt: 1.7, kind: 'bike', cls: 'cycle', mass: 90, weight: 3.5, pace: 0.36, accel: 1.0, lamp: [0, 0, 0], tail: [0, 0, 0], colors: [0xd8d4c8, 0x8a9aa8, 0xb8a078, 0x6f7f5a, 0xa34a3a, 0x50607a], shadow: false },
  { name: 'handcart', build: buildHandcart, len: 3.4, wid: 1.3, hgt: 1.75, kind: 'other', cls: 'cart', mass: 350, weight: 1.5, pace: 0.11, accel: 0.5, lamp: [0, 0, 0], tail: [0, 0, 0], colors: [0xffffff], shadow: true, zOff: 0.45 },
  // parked only
  { name: 'scooter-parked', build: (d) => buildScooter(false, d), len: 1.85, wid: 0.7, hgt: 1.25, kind: 'bike', cls: 'bike', mass: 110, weight: 0, pace: 0, accel: 0, lamp: [0, 0, 0], tail: [0, 0, 0], colors: BIKE_COLORS, shadow: false },
  { name: 'moto-parked', build: (d) => buildMoto(0, d), len: 2.0, wid: 0.72, hgt: 1.25, kind: 'bike', cls: 'bike', mass: 120, weight: 0, pace: 0, accel: 0, lamp: [0, 0, 0], tail: [0, 0, 0], colors: BIKE_COLORS, shadow: false },
];

export const T = Object.fromEntries(TYPES.map((t, i) => [t.name, i])) as Record<string, number>;
