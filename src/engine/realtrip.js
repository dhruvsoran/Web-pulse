// Turns trips recorded with the SDK (pulse.record) into traces the
// side-by-side test can replay. The last file is "today"; earlier files
// are past trips that teach Route Memory where the link died.
import { isDegraded } from './traces.js';

const R = 6371000;
const toRad = (d) => (d * Math.PI) / 180;
export function meters(a, b) {
  const x = toRad(b.lng - a.lng) * Math.cos(toRad((a.lat + b.lat) / 2));
  const y = toRad(b.lat - a.lat);
  return Math.sqrt(x * x + y * y) * R;
}

export function parseTrip(text) {
  const trip = typeof text === 'string' ? JSON.parse(text) : text;
  if (!trip || !Array.isArray(trip.samples) || trip.samples.length < 20) throw new Error('This file is not a WebPulse trip, or it is shorter than 20 seconds.');
  return trip;
}

// Reference path with cumulative distance, from the first trip with GPS
export function pathOf(trip) {
  const pts = [];
  let d = 0;
  let prev = null;
  for (const s of trip.samples) {
    if (s.lat == null) continue;
    const p = { lat: s.lat, lng: s.lng };
    if (prev) {
      const step = meters(prev, p);
      if (step > 200) continue; // GPS jump, skip
      d += step;
    }
    pts.push({ ...p, d });
    prev = p;
  }
  return pts.length > 10 ? pts : null;
}

function project(path, p) {
  let best = Infinity;
  let d = null;
  for (let i = 0; i < path.length; i += 2) {
    const m = meters(path[i], p);
    if (m < best) {
      best = m;
      d = path[i].d;
    }
  }
  return best < 250 ? d : null;
}

export function tripToTrace(trip, path = null) {
  const byT = new Map(trip.samples.map((s) => [s.t, s]));
  const t0 = Math.min(...trip.samples.map((s) => s.t));
  const t1 = Math.max(...trip.samples.map((s) => s.t));
  const kb = trip.samples.filter((s) => s.kbps || s.hint).map((s) => [s.t, s.kbps || s.hint]);
  const kbAt = (t) => {
    let best = null;
    for (const [tt, v] of kb) if (best == null || Math.abs(tt - t) < Math.abs(best[0] - t)) best = [tt, v];
    return best ? best[1] : 5000;
  };
  const out = [];
  let last = null;
  let lastPos = 0;
  for (let t = t0; t <= t1; t++) {
    const s = byT.get(t) || last; // a missing second keeps the previous reading
    if (!s) continue;
    last = s;
    const offline = !s.ok;
    let pos = lastPos + 1;
    if (path && s.lat != null) {
      const p = project(path, s);
      if (p != null) pos = p;
      else pos = lastPos;
    } else if (path) pos = lastPos;
    lastPos = pos;
    const sample = {
      t: t - t0,
      pos,
      rtt: offline ? 1500 : Math.max(20, s.rtt),
      down: offline ? 50 : Math.max(40, kbAt(t)),
      loss: offline ? 1 : 0.005,
      offline,
      zone: offline ? 'outage' : 'stable',
    };
    sample.degraded = isDegraded(sample);
    out.push(sample);
  }
  return out;
}

export function tripsToScenario(trips) {
  const today = trips[trips.length - 1];
  const past = trips.slice(0, -1);
  const path = pathOf(trips.find((t) => pathOf(t)) || today);
  const trace = tripToTrace(today, path);
  const length = path ? path[path.length - 1].d : trace.length;
  const offline = trace.filter((s) => s.offline).length;
  const date = new Date(today.startedAt || Date.now()).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  const synthetic = trips.some((t) => t.synthetic);
  return {
    id: 'custom',
    name: synthetic ? 'Example trips (synthetic)' : 'Your recorded trip',
    short: synthetic ? 'Example trip' : 'Your trip',
    blurb: `${synthetic ? 'Synthetic example, not a real recording. ' : ''}Recorded ${date}: ${Math.round(trace.length / 60)} min, ${offline} s with no connection.${path ? ` ${past.length ? `${past.length} earlier trip${past.length > 1 ? 's' : ''} teach Route Memory.` : 'Load earlier trips too, so Route Memory has something to remember.'}` : ' No location in this file, so Route Memory is off.'}`,
    route: path ? { kind: 'Your route', stops: {} } : null,
    custom: {
      trace,
      past: path ? past.map((t) => tripToTrace(t, path)) : [],
      stops: path ? [{ pos: 0, name: 'Start' }, { pos: length, name: 'End' }] : [],
      length,
    },
  };
}
