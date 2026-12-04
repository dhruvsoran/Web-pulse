// Writes SYNTHETIC example trips in the recorder's file format, so the
// "Load your trips" button can be tried without riding a train first.
// Real recordings from pulse.record() have exactly the same shape.
import { writeFileSync, mkdirSync } from 'node:fs';
import { buildTrace, SCENARIOS } from '../src/engine/traces.js';
import { createRng } from '../src/engine/rng.js';

mkdirSync('samples', { recursive: true });
const sc = SCENARIOS[0];
const start = { lat: 28.6328, lng: 77.2197 }; // illustrative line heading east
for (let day = 1; day <= 3; day++) {
  const trace = buildTrace(sc.segments, 900 + day, { jitter: 0.15 });
  const rng = createRng(day * 77);
  const total = trace[trace.length - 1].pos;
  const samples = trace.map((s) => {
    const f = s.pos / total;
    return {
      t: s.t,
      at: Date.UTC(2026, 11, day, 3, 30) + s.t * 1000,
      ok: !s.offline && !rng.chance(s.loss),
      rtt: s.offline ? null : Math.round(s.rtt),
      kbps: s.t % 12 === 0 && !s.offline ? Math.round(s.down) : null,
      hint: null,
      lat: start.lat + f * 0.004 + rng.normal() * 0.00005,
      lng: start.lng + f * 0.045 + rng.normal() * 0.00005,
      acc: 15,
      mode: 'normal',
      risk: 0,
    };
  });
  const trip = { version: 1, synthetic: true, startedAt: new Date(Date.UTC(2026, 11, day, 3, 30)).toISOString(), device: 'synthetic example', samples };
  writeFileSync(`samples/synthetic-trip-day${day}.json`, JSON.stringify(trip));
}
console.log('wrote samples/synthetic-trip-day{1,2,3}.json');
