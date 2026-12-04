// Route Memory: the device remembers where along a route it lost the
// connection on previous trips, and warns before reaching those places
// again. This catches what signal trends cannot: sudden drops such as a
// lift, a tunnel mouth or a known dead stretch of highway.
//
// Everything stays on the device (IndexedDB in the browser). Positions are
// coarse route positions, not raw GPS traces.


export function zonesFromTrip(samples, minLen = 2) {
  const out = [];
  let cur = null;
  for (const s of samples) {
    if (s.degraded) {
      if (!cur) cur = { start: s.pos, end: s.pos, sudden: s.zone === 'sudden-drop' };
      cur.end = s.pos;
    } else if (cur) {
      out.push(cur);
      cur = null;
    }
  }
  if (cur) out.push(cur);
  return out.filter((z) => z.end - z.start >= minLen);
}

// Merge dead zones seen on several past trips into a memory map.
// pad: slack when matching zones across trips (route-seconds in the
// built-in trips, metres for recorded ones)
export function learnZones(trips, minSeen = 2, pad = 3) {
  const clusters = [];
  trips.forEach((trip, ti) => {
    for (const z of zonesFromTrip(trip, pad > 3 ? 0 : 2)) {
      const c = clusters.find((k) => z.start <= k.end + pad && z.end >= k.start - pad);
      if (c) {
        c.start = Math.min(c.start, z.start);
        c.end = Math.max(c.end, z.end);
        c.trips.add(ti);
        c.sudden = c.sudden || z.sudden;
      } else clusters.push({ start: z.start, end: z.end, trips: new Set([ti]), sudden: z.sudden });
    }
  });
  return clusters
    .map((c) => ({ start: c.start, end: c.end, seen: c.trips.size, of: trips.length, sudden: c.sudden }))
    .filter((c) => c.seen >= minSeen)
    .sort((a, b) => a.start - b.start);
}

export class RouteMemory {
  constructor(zones, stops = []) {
    this.zones = zones;
    this.stops = stops;
    this.track = []; // recent [t, pos] fixes for speed estimate
  }

  update(t, pos) {
    this.track.push([t, pos]);
    if (this.track.length > 12) this.track.shift();
  }

  get speed() {
    if (this.track.length < 3) return 1;
    const [t0, p0] = this.track[0];
    const [t1, p1] = this.track[this.track.length - 1];
    return t1 > t0 ? Math.max(0, (p1 - p0) / (t1 - t0)) : 1;
  }

  get pos() {
    return this.track.length ? this.track[this.track.length - 1][1] : 0;
  }

  // Name a place by the stop before it, e.g. "after Mandi House".
  placeName(pos) {
    const prev = [...this.stops].reverse().find((s) => s.pos <= pos + 1);
    return prev ? `after ${prev.name}` : 'ahead';
  }

  // Next remembered dead zone within the horizon, and its risk.
  lookahead(horizon = 15) {
    const pos = this.pos;
    const v = this.speed;
    if (v < 0.2) return null; // standing still: nothing is approaching
    for (const z of this.zones) {
      if (z.end < pos) continue;
      const ttz = (z.start - pos) / v;
      if (ttz > horizon) return null;
      const confidence = z.seen / z.of;
      return { zone: z, ttz: Math.max(0, ttz), risk: 0.97 * confidence, place: this.placeName(z.start) };
    }
    return null;
  }
}
