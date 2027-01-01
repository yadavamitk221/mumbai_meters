// Runs zonecalc.ts off the main thread (see zones.ts).
import { computeZones } from './zonecalc';
import type { ZoneInput } from './zonecalc';

const scope = self as unknown as { onmessage: ((e: MessageEvent<ZoneInput>) => void) | null; postMessage(message: unknown, transfer?: Transferable[]): void };
scope.onmessage = (e) => {
  try {
    const out = computeZones(e.data);
    scope.postMessage(out, [out.data.buffer]);
  } catch (err) {
    scope.postMessage({ error: String(err) });
  }
};
