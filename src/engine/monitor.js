// Network monitor + connectivity predictor.
// The same code runs in three places: the browser lab simulation, the
// live mode (real probes against the real network) and the Node script
// that generates the training dataset. That keeps training and
// inference features identical.
import { DEGRADED } from './traces.js';

export const FEATURES = [
  'lrtt', // smoothed log round-trip time
  'rttSlope', // trend of log RTT over the last 8 good probes (per second)
  'ldown', // smoothed log downlink (kbps)
  'downSlope', // trend of log downlink
  'failRate', // share of the last 10 probes that failed
  'jitter', // std-dev of log RTT, rises as signal gets unstable
  'sinceFail', // seconds since last failed probe, scaled 0..1
  'downDip', // how far the recent minimum sits below the average
  'rttRise', // smoothed log RTT minus its level 12-25 s ago
  'downDrop', // smoothed log downlink minus its level 12-25 s ago
  'rttSlopeShort', // RTT trend over the last 4 good probes
];

const slope = (pts) => {
  if (pts.length < 3) return 0;
  const n = pts.length;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const [x, y] of pts) {
    sx += x; sy += y; sxx += x * x; sxy += x * y;
  }
  const d = n * sxx - sx * sx;
  return d === 0 ? 0 : (n * sxy - sx * sy) / d;
};

export class Monitor {
  constructor() {
    this.probes = []; // { t, ok, rtt, kbps }
    this.lrtt = null;
    this.ldown = null;
    this.lastFailT = -999;
    this.consecutiveFails = 0;
  }

  addProbe(t, ok, rtt, kbps) {
    this.probes.push({ t, ok, rtt, kbps });
    if (this.probes.length > 30) this.probes.shift();
    if (ok) {
      this.consecutiveFails = 0;
      const lr = Math.log(Math.max(5, rtt));
      this.lrtt = this.lrtt == null ? lr : this.lrtt * 0.65 + lr * 0.35;
      if (kbps) {
        const ld = Math.log(Math.max(10, kbps));
        this.ldown = this.ldown == null ? ld : this.ldown * 0.65 + ld * 0.35;
      }
    } else {
      this.consecutiveFails += 1;
      this.lastFailT = t;
    }
  }

  get rtt() {
    return this.lrtt == null ? null : Math.exp(this.lrtt);
  }
  get down() {
    return this.ldown == null ? null : Math.exp(this.ldown);
  }
  get offline() {
    return this.consecutiveFails >= 2;
  }
  // What the client currently experiences, judged only from its own probes.
  get degradedNow() {
    if (this.offline) return true;
    if (this.lrtt == null) return false;
    return this.down < DEGRADED.downBelow || this.rtt > DEGRADED.rttAbove;
  }

  features(t) {
    const recent = this.probes.slice(-10);
    const good = this.probes.filter((p) => p.ok).slice(-8);
    const lr = good.map((p) => [p.t, Math.log(Math.max(5, p.rtt))]);
    const ld = good.filter((p) => p.kbps).map((p) => [p.t, Math.log(Math.max(10, p.kbps))]);
    const mean = lr.reduce((a, b) => a + b[1], 0) / Math.max(1, lr.length);
    const jitter = lr.length > 1 ? Math.sqrt(lr.reduce((a, b) => a + (b[1] - mean) ** 2, 0) / lr.length) : 0;
    const last4 = ld.slice(-4).map((p) => p[1]);
    const lrtt = this.lrtt ?? Math.log(100);
    const ldown = this.ldown ?? Math.log(5000);
    const old = this.probes.filter((p) => p.ok && p.t <= t - 12 && p.t >= t - 25);
    const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
    const oldR = avg(old.map((p) => Math.log(Math.max(5, p.rtt))));
    const oldD = avg(old.filter((p) => p.kbps).map((p) => Math.log(Math.max(10, p.kbps))));
    return {
      lrtt,
      rttSlope: slope(lr),
      ldown,
      downSlope: slope(ld),
      failRate: recent.length ? recent.filter((p) => !p.ok).length / recent.length : 0,
      jitter,
      sinceFail: Math.min(30, t - this.lastFailT) / 30,
      downDip: last4.length ? Math.min(...last4) - ldown : 0,
      rttRise: oldR == null ? 0 : lrtt - oldR,
      downDrop: oldD == null ? 0 : ldown - oldD,
      rttSlopeShort: slope(lr.slice(-4)),
    };
  }

  // Rough time-to-degradation by extrapolating the current trends.
  eta(f) {
    const cands = [];
    if (f.downSlope < -0.02) cands.push((Math.log(DEGRADED.downBelow) - f.ldown) / f.downSlope);
    if (f.rttSlope > 0.02) cands.push((Math.log(DEGRADED.rttAbove) - f.lrtt) / f.rttSlope);
    const pos = cands.filter((c) => c > 0 && Number.isFinite(c));
    return pos.length ? Math.min(30, Math.max(1, Math.min(...pos))) : null;
  }
}

export function predictRisk(model, f) {
  let z = model.intercept;
  model.features.forEach((name, i) => {
    z += model.coef[i] * ((f[name] - model.mean[i]) / model.std[i]);
  });
  return 1 / (1 + Math.exp(-z));
}

// Simulated probe against a ground-truth sample. In live mode the real
// fetch timing replaces this.
export function simulateProbe(sample, rng) {
  if (sample.offline) return { ok: false };
  if (rng.chance(Math.min(0.5, sample.loss * 1.5))) return { ok: false };
  const rtt = sample.rtt * rng.logNormal(0.15) + 5;
  if (rtt > 2500) return { ok: false };
  return { ok: true, rtt, kbps: sample.down * rng.logNormal(0.3) };
}
