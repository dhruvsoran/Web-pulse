// Network condition traces: one sample per second describing what the
// network really looks like (ground truth). Clients never read these
// directly; they only see what their probes and requests experience.
import { createRng } from './rng.js';

export const LEVELS = {
  wifi: { rtt: 35, down: 22000, loss: 0.002 },
  '4g': { rtt: 65, down: 9000, loss: 0.005 },
  '3g': { rtt: 220, down: 1400, loss: 0.01 },
  weak: { rtt: 520, down: 380, loss: 0.025 },
  edge: { rtt: 950, down: 150, loss: 0.06 },
  congested: { rtt: 1500, down: 110, loss: 0.08 },
};

// A second counts as "degraded" when a typical app request would be
// painfully slow or impossible. The predictor is trained to forecast this.
export const DEGRADED = { downBelow: 300, rttAbove: 900 };
export const isDegraded = (s) =>
  s.offline || s.down < DEGRADED.downBelow || s.rtt > DEGRADED.rttAbove;

const lerpLog = (a, b, f) => Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * f);

/**
 * Build a per-second trace from a list of segments.
 * Segment types:
 *  hold    { level, dur }       steady conditions
 *  fade    { to, dur }          gradual decline (signal fading, crowd building)
 *  outage  { dur }              dead link (tunnel, lift) after a fade
 *  drop    { dur }              sudden dead link with no warning
 *  ramp    { to, dur }          recovery
 *
 * Every sample also carries `pos`: where the user is along the route,
 * measured in "nominal route seconds". With `jitter`, each segment takes a
 * little more or less time (a slower train, a red light), but the places
 * stay where they are. That is what Route Memory learns from.
 */
export function buildTrace(segments, seed = 7, { jitter = 0 } = {}) {
  const rng = createRng(seed);
  const jrng = createRng(seed * 31 + 17);
  const samples = [];
  let cur = { ...LEVELS[segments[0].level || '4g'] };
  let noiseR = 0;
  let noiseD = 0;
  let t = 0;
  let segPos = 0;

  const push = (base, zone, offline, pos, jitterBoost = 0) => {
    // AR(1) noise so jitter looks like real measurements, not white noise
    noiseR = 0.6 * noiseR + 0.4 * rng.normal();
    noiseD = 0.6 * noiseD + 0.4 * rng.normal();
    const qual = Math.min(1, Math.log(base.rtt / 30) / Math.log(60)); // 0 good .. 1 bad
    const sr = 0.1 + 0.15 * qual + jitterBoost;
    const sd = 0.14 + 0.18 * qual + jitterBoost;
    samples.push({
      t,
      pos,
      rtt: Math.round(base.rtt * Math.exp(noiseR * sr)),
      down: Math.round(base.down * Math.exp(noiseD * sd)),
      loss: offline ? 1 : Math.min(0.5, base.loss * (1 + Math.abs(rng.normal()) * 0.5)),
      offline,
      zone,
    });
    t += 1;
  };

  for (const seg of segments) {
    const dur = jitter ? Math.max(1, Math.round(seg.dur * (1 + jrng.range(-jitter, jitter)))) : seg.dur;
    const posAt = (i) => segPos + (i / dur) * seg.dur;
    if (seg.type === 'hold') {
      cur = { ...LEVELS[seg.level] };
      for (let i = 0; i < dur; i++) push(cur, cur.down < 300 ? 'poor' : 'stable', false, posAt(i));
    } else if (seg.type === 'fade' || seg.type === 'ramp') {
      const from = { ...cur };
      const to = LEVELS[seg.to];
      for (let i = 1; i <= dur; i++) {
        const f = i / dur;
        // fades accelerate toward the end, recoveries are quick at first
        const e = seg.type === 'fade' ? f * f * 0.6 + f * 0.4 : Math.sqrt(f);
        const base = {
          rtt: lerpLog(from.rtt, to.rtt, e),
          down: lerpLog(from.down, to.down, e),
          loss: from.loss + (to.loss - from.loss) * e,
        };
        push(base, seg.type === 'fade' ? 'fading' : 'recovering', false, posAt(i - 1), seg.type === 'fade' ? 0.08 * f : 0);
      }
      cur = { ...to };
    } else if (seg.type === 'outage' || seg.type === 'drop') {
      for (let i = 0; i < dur; i++) push(LEVELS.edge, seg.type === 'drop' ? 'sudden-drop' : 'outage', true, posAt(i));
      cur = { ...LEVELS.edge };
    }
    segPos += seg.dur;
  }
  for (const s of samples) s.degraded = isDegraded(s);
  return samples;
}

// Where each named stop sits along the route (nominal route seconds).
export function routeStops(sc) {
  if (!sc.route) return [];
  const starts = [];
  let p = 0;
  for (const seg of sc.segments) {
    starts.push(p);
    p += seg.dur;
  }
  return Object.entries(sc.route.stops).map(([i, name]) => ({ pos: starts[+i], name }));
}
export const routeLength = (sc) => sc.segments.reduce((a, s) => a + s.dur, 0);

const S = {
  hold: (level, dur) => ({ type: 'hold', level, dur }),
  fade: (to, dur) => ({ type: 'fade', to, dur }),
  ramp: (to, dur) => ({ type: 'ramp', to, dur }),
  outage: (dur) => ({ type: 'outage', dur }),
  drop: (dur) => ({ type: 'drop', dur }),
};

export const SCENARIOS = [
  {
    id: 'metro',
    name: 'Metro commute',
    short: 'Metro',
    blurb: 'Underground stretches between stations. Signal fades, then drops for 15–20 s at a time.',
    seed: 11,
    route: { kind: 'Metro line', stops: { 0: 'Rajiv Chowk', 4: 'Mandi House', 8: 'Pragati Maidan', 12: 'Indraprastha' } },
    segments: [
      S.hold('4g', 28), S.fade('edge', 14), S.outage(18), S.ramp('4g', 6),
      S.hold('4g', 30), S.fade('edge', 12), S.outage(22), S.ramp('4g', 5),
      S.hold('4g', 26), S.fade('edge', 12), S.outage(14), S.ramp('4g', 6),
      S.hold('4g', 40),
    ],
  },
  {
    id: 'handoff',
    name: 'Office to street',
    short: 'Office lift',
    blurb: 'Walking out of office Wi-Fi onto 4G, then a lift ride with no warning at all.',
    seed: 23,
    route: { kind: 'Walk and lift', stops: { 0: 'Desk, Wi-Fi', 4: 'Street', 8: 'Lift', 9: 'Client floor' } },
    segments: [
      S.hold('wifi', 35), S.fade('weak', 10), S.fade('edge', 6), S.outage(6), S.ramp('4g', 4),
      S.hold('4g', 40), S.fade('3g', 15), S.hold('3g', 25),
      S.drop(10), S.ramp('4g', 5), S.hold('4g', 60),
    ],
  },
  {
    id: 'highway',
    name: 'Highway drive',
    short: 'Highway',
    blurb: 'Patchy rural coverage: 3G stretches, dead zones between towers and a few sudden gaps.',
    seed: 37,
    route: { kind: 'Expressway', stops: { 0: 'Meerut', 5: 'Partapur', 10: 'Modinagar', 12: 'Muradnagar', 15: 'Ghaziabad' } },
    segments: [
      S.hold('4g', 20), S.fade('3g', 10), S.hold('3g', 15), S.fade('edge', 12), S.outage(15),
      S.ramp('3g', 8), S.hold('3g', 20), S.fade('edge', 10), S.hold('edge', 15), S.ramp('4g', 10),
      S.hold('4g', 20), S.drop(6), S.ramp('3g', 4), S.hold('3g', 20), S.ramp('4g', 10), S.hold('4g', 25),
    ],
  },
  {
    id: 'stadium',
    name: 'Stadium crowd',
    short: 'Stadium',
    blurb: 'Thousands of phones on one tower. No outage, but latency climbs until requests crawl. The rider is standing still, so there is no route to remember.',
    seed: 41,
    segments: [
      S.hold('4g', 30), S.fade('congested', 30), S.hold('congested', 35), S.ramp('3g', 15),
      S.hold('3g', 20), S.fade('congested', 15), S.hold('congested', 25), S.ramp('4g', 15),
      S.hold('4g', 40),
    ],
  },
];

export const scenarioTrace = (sc, opts = {}) => buildTrace(sc.segments, sc.seed, opts);

// Randomised traces for training and held-out evaluation of the predictor.
export function randomSegments(seed, duration = 300) {
  const rng = createRng(seed * 7919 + 3);
  const goods = ['wifi', '4g', '4g', '3g'];
  const bads = ['edge', 'congested', 'edge'];
  const segs = [];
  let total = 0;
  let good = rng.pick(goods);
  const add = (s) => {
    segs.push(s);
    total += s.dur;
  };
  while (total < duration) {
    add(S.hold(good, rng.int(12, 45)));
    const r = rng.next();
    if (r < 0.6) {
      add(S.fade(rng.pick(bads), rng.int(7, 22)));
      if (rng.chance(0.6)) add(S.outage(rng.int(5, 25)));
      else add(S.hold(rng.pick(bads), rng.int(6, 25)));
    } else if (r < 0.82) {
      add(S.drop(rng.int(3, 14)));
    } else {
      add(S.fade('weak', rng.int(8, 16)));
      add(S.hold('weak', rng.int(5, 15)));
    }
    good = rng.pick(goods);
    add(S.ramp(good, rng.int(3, 10)));
  }
  return segs;
}
