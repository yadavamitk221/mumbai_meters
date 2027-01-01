// Footprints without a `landmark` key that the landmarks module draws itself (the university library, convocation
// hall and quadrangle around the Rajabai tower). The buildings module imports this and skips them, so nothing is drawn
// twice. Pure function of the city data: it runs before the landmarks module is initialised.
import type { City } from '../../core/city';
import type { Building } from '../../core/types';

export interface UniversityGroup {
  /** the long library range the clock tower stands against */
  library: Building | null;
  /** Cowasjee Jehangir Convocation Hall, south of the library (apse at its south end) */
  hall: Building | null;
  /** the U-shaped range behind, fronting Mahatma Gandhi Road */
  quad: Building | null;
}

/** The University of Mumbai (Fort campus) footprints, found by position relative to the Rajabai tower. */
export function universityGroup(city: City): UniversityGroup {
  const none: UniversityGroup = { library: null, hall: null, quad: null };
  const tower = city.landmark('rajabai')[0];
  if (!tower) return none;
  const [tx, tz] = tower.c;
  const plain = (x: number, z: number, minArea: number, maxArea: number): Building | null => {
    const b = city.buildingAt(x, z);
    return b && !b.landmark && b.kind !== 'roof' && b.kind !== 'stadium' && b.area >= minArea && b.area <= maxArea ? b : null;
  };
  // tower at (214, 92): the library is the range right behind it (east), the hall 80 m south, the quadrangle 100 m east
  const library = plain(tx + 14, tz - 6, 500, 2000);
  const hall = plain(tx + 18, tz + 82, 500, 1600);
  let quad = plain(tx + 102, tz + 28, 3000, 7000);
  if (quad && (quad === library || quad === hall)) quad = null;
  return { library, hall: hall === library ? null : hall, quad };
}

export function extraClaims(city: City): Set<number> {
  const g = universityGroup(city);
  const out = new Set<number>();
  for (const b of [g.library, g.hall, g.quad]) if (b) out.add(b.id);
  return out;
}
