// Real-world Route Memory: remembers map cells (~130 m) where the
// connection failed, per trip, and looks ahead along the current heading.
// Stored only on the device.
const CELL = 0.0012; // degrees, about 130 m

export const cellKey = (lat, lng) => `${Math.round(lat / CELL)}:${Math.round(lng / CELL)}`;

const metersPerDeg = (lat) => ({ lat: 111320, lng: 111320 * Math.cos((lat * Math.PI) / 180) });

export class GeoMemory {
  constructor(cells = {}, { minTrips = 2 } = {}) {
    this.cells = cells; // key -> { trips: [tripId], hits, last, lat, lng }
    this.minTrips = minTrips;
  }

  mark(fix, tripId) {
    const k = cellKey(fix.lat, fix.lng);
    const c = (this.cells[k] ||= { trips: [], hits: 0, lat: fix.lat, lng: fix.lng });
    if (!c.trips.includes(tripId)) c.trips = [...c.trips, tripId].slice(-10);
    c.hits++;
    c.last = Date.now();
    return c;
  }

  get zones() {
    return Object.values(this.cells).filter((c) => c.trips.length >= this.minTrips);
  }

  // track: recent fixes [{ t (s), lat, lng }], oldest first
  lookahead(track, horizon = 15) {
    if (!track.length) return null;
    const last = track[track.length - 1];
    const known = (lat, lng) => {
      const c = this.cells[cellKey(lat, lng)];
      return c && c.trips.length >= this.minTrips ? c : null;
    };
    const here = known(last.lat, last.lng);
    const risk = (c) => Math.max(0.6, 0.97 * (1 - 0.5 ** c.trips.length));
    if (here) return { ttz: 0, risk: risk(here), zone: { seen: here.trips.length, of: Math.max(here.trips.length, this.minTrips) }, place: 'here' };
    const first = track.find((f) => last.t - f.t <= 10) || track[0];
    const dt = last.t - first.t;
    if (dt < 2) return null;
    const vLat = (last.lat - first.lat) / dt;
    const vLng = (last.lng - first.lng) / dt;
    const m = metersPerDeg(last.lat);
    const speed = Math.hypot(vLat * m.lat, vLng * m.lng);
    if (speed < 0.8) return null; // standing still
    for (let s = 1; s <= horizon; s++) {
      const c = known(last.lat + vLat * s, last.lng + vLng * s);
      if (c) return { ttz: s, risk: risk(c), zone: { seen: c.trips.length, of: Math.max(c.trips.length, this.minTrips) }, place: 'ahead' };
    }
    return null;
  }
}
