// Simulated network link for one device. Requests go through a latency
// phase (one RTT plus server time) and a transfer phase that shares the
// available bandwidth with other in-flight transfers. Dead links (tunnels)
// make requests hang until their timeout, like a real phone does.
export class Link {
  constructor(trace, rng) {
    this.trace = trace;
    this.rng = rng;
    this.active = [];
    this.bytes = 0;
    this.failed = 0;
    this.completed = 0;
    this.nextId = 1;
  }

  sample(t) {
    return this.trace[Math.min(this.trace.length - 1, Math.floor(t))];
  }

  send(t, { bytes, timeout = 15, serverTime = 0.05, onOk, onFail, tag }) {
    const s = this.sample(t);
    const req = {
      id: this.nextId++,
      tag,
      bytes,
      timeout,
      elapsed: 0,
      latLeft: s.rtt / 1000 + serverTime,
      bytesLeft: bytes,
      onOk,
      onFail,
      // connection resets happen more often on lossy links
      resetAt: !s.offline && this.rng.chance(s.loss * 0.6) ? s.rtt / 1000 + 0.2 : null,
    };
    this.active.push(req);
    return req;
  }

  tick(t, dt) {
    if (!this.active.length) return;
    const s = this.sample(t);
    const transferring = this.active.filter((r) => r.latLeft <= 0).length || 1;
    const goodputKbps = s.down * Math.max(0.05, 1 - 4 * s.loss);
    const share = (goodputKbps * 1000) / 8 / transferring; // bytes per second each
    const done = [];
    for (const r of this.active) {
      r.elapsed += dt;
      if (r.resetAt != null && r.elapsed >= r.resetAt) {
        done.push([r, false, 'Connection reset']);
        continue;
      }
      if (r.elapsed >= r.timeout) {
        done.push([r, false, 'Request timed out']);
        continue;
      }
      if (s.offline) continue; // dead link: nothing moves
      if (r.latLeft > 0) {
        r.latLeft -= dt;
        continue;
      }
      const moved = Math.min(r.bytesLeft, share * dt);
      r.bytesLeft -= moved;
      this.bytes += moved;
      if (r.bytesLeft <= 0) done.push([r, true]);
    }
    for (const [r, ok, err] of done) {
      this.active.splice(this.active.indexOf(r), 1);
      if (ok) {
        this.completed++;
        r.onOk?.(r);
      } else {
        this.failed++;
        r.onFail?.(r, err);
      }
    }
  }

  cancel(req) {
    const i = this.active.indexOf(req);
    if (i >= 0) this.active.splice(i, 1);
  }
}

export const signalBars = (s) => {
  if (s.offline) return 0;
  if (s.down > 8000) return 4;
  if (s.down > 1500) return 3;
  if (s.down > 400) return 2;
  return 1;
};
