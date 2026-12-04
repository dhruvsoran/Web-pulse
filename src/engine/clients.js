// Two versions of the same delivery-rider app running the same user
// script on the same network:
//   StandardClient - a typical well-built SPA: fetch on demand, browser
//                    image cache, one automatic retry, fixed sync timers.
//   PulseClient    - WebPulse runtime: forecasts degradation and acts
//                    before it happens (prefetch, flush, lean payloads,
//                    on-device compute, durable outbox, adaptive sync).
import { Link } from './link.js';
import { Monitor, predictRisk, simulateProbe } from './monitor.js';
import { createRng } from './rng.js';

export const SIZE = {
  orders: 36000,
  order: 14000,
  mapHigh: 160000,
  mapLow: 38000,
  eta: 4000,
  chat: 2000,
  photoHigh: 420000,
  photoLow: 110000,
  locBase: 400,
  locPoint: 300,
  analytics: 3000,
  probe: 300,
  lean: 0.45, // compact JSON field set used when the link is expected to struggle
};

export const ORDER_IDS = Array.from({ length: 40 }, (_, i) => 1041 + i);

// ---------------------------------------------------------------- rider
// The user. Same think times for both apps (same seed), so any
// difference in progress comes from the app, not the person.
export class Rider {
  constructor(client, rng) {
    this.client = client;
    this.rng = rng;
    this.k = 0;
    this.queue = [];
    this.nextAt = 1;
    this.current = null;
    this.plan();
  }

  plan() {
    const id = ORDER_IDS[this.k % ORDER_IDS.length];
    this.queue.push({ type: 'list' }, { type: 'detail', id });
    if (this.rng.chance(0.4)) this.queue.push({ type: 'chat', id });
    this.queue.push({ type: 'deliver', id });
    this.k++;
  }

  tick(t) {
    if (this.current || t < this.nextAt) return;
    if (!this.queue.length) this.plan();
    const action = this.queue[0];
    const started = t;
    this.current = action;
    const ui = this.client.ui;
    ui.screen = action.type;
    ui.orderId = action.id ?? ui.orderId;
    ui.waiting = true;
    ui.waitingSince = t;
    ui.error = null;
    this.client.perform(t, action, (now, ok, msg) => {
      this.current = null;
      ui.waiting = false;
      const wait = now - started;
      const m = this.client.metrics;
      m.actions++;
      m.waitTotal += wait;
      if (wait > 2) m.stalls++;
      m.waits.push(wait);
      if (ok) {
        this.queue.shift();
        if (action.type === 'deliver') m.deliveries++;
        ui.flash = msg || null;
        ui.flashAt = now;
        this.nextAt = now + this.rng.range(2.5, 6);
      } else {
        m.errors++;
        ui.error = msg;
        ui.errorAt = now;
        this.nextAt = now + 3; // user reads the error, taps retry
      }
    });
  }
}

const baseMetrics = () => ({
  actions: 0,
  waitTotal: 0,
  waits: [],
  stalls: 0,
  errors: 0,
  deliveries: 0,
  synced: 0,
  locGenerated: 0,
  locDelivered: 0,
  cacheHits: 0,
  localCompute: 0,
  syncDelays: [],
});

// ------------------------------------------------------- standard client
export class StandardClient {
  constructor(trace, rng) {
    this.kind = 'standard';
    this.link = new Link(trace, rng);
    this.metrics = baseMetrics();
    this.imageCache = new Set();
    this.ui = { screen: 'list', waiting: false, error: null };
    this.nextLoc = 5;
    this.nextAnalytics = 12;
  }

  // fetch a list of resources; one automatic retry per resource
  fetchAll(t, items, cb) {
    let pending = items.length;
    let failed = null;
    if (!pending) return cb(t, true);
    const finish = (now) => {
      if (--pending === 0) cb(now, !failed, failed);
    };
    for (const it of items) {
      const attempt = (now, n) =>
        this.link.send(now, {
          bytes: it.bytes,
          serverTime: it.serverTime,
          timeout: 15,
          tag: it.key,
          onOk: () => {
            if (it.cache) this.imageCache.add(it.key);
            finish(this.now);
          },
          onFail: (_r, err) => {
            if (n === 0) attempt(this.now, 1);
            else {
              failed = err === 'Request timed out' ? "Couldn't reach the server. Check your connection and retry." : 'Network error. Retry.';
              finish(this.now);
            }
          },
        });
      attempt(t, 0);
    }
  }

  perform(t, action, cb) {
    const ok = (now) => cb(now, true);
    switch (action.type) {
      case 'list':
        return this.fetchAll(t, [{ key: 'orders', bytes: SIZE.orders }], (now, good, e) => cb(now, good, e));
      case 'detail': {
        const items = [
          { key: `order/${action.id}`, bytes: SIZE.order },
          { key: `eta/${action.id}`, bytes: SIZE.eta, serverTime: 0.6 },
        ];
        if (!this.imageCache.has(`map/${action.id}`)) items.push({ key: `map/${action.id}`, bytes: SIZE.mapHigh, cache: true });
        else this.metrics.cacheHits++;
        return this.fetchAll(t, items, (now, good, e) => cb(now, good, e));
      }
      case 'chat':
        return this.fetchAll(t, [{ key: 'chat', bytes: SIZE.chat }], (now, good, e) => (good ? ok(now) : cb(now, false, e)));
      case 'deliver':
        return this.fetchAll(t, [{ key: `proof/${action.id}`, bytes: SIZE.photoHigh }], (now, good, e) => {
          if (good) this.metrics.synced++;
          cb(now, good, good ? 'Delivery confirmed' : e);
        });
      default:
        return ok(t);
    }
  }

  tick(t, dt) {
    this.now = t;
    if (t >= this.nextLoc) {
      this.nextLoc += 5;
      this.metrics.locGenerated++;
      this.link.send(t, {
        bytes: SIZE.locBase + SIZE.locPoint,
        timeout: 15,
        onOk: () => this.metrics.locDelivered++,
      });
    }
    if (t >= this.nextAnalytics) {
      this.nextAnalytics += 12;
      this.link.send(t, { bytes: SIZE.analytics, timeout: 15 });
    }
    this.link.tick(t, dt);
  }
}

// ---------------------------------------------------------- pulse client
export const MODES = {
  NORMAL: 'normal',
  PREPARE: 'prepare',
  DEGRADED: 'degraded',
  OFFLINE: 'offline',
};

export class PulseClient {
  constructor(trace, rng, model, probeRng, { predictive = true, memory = null } = {}) {
    this.kind = 'pulse';
    this.predictive = predictive; // false = reactive offline-first baseline (ablation)
    this.memory = memory; // RouteMemory or null
    this.gpsRng = createRng(991);
    this.riskTrend = 0;
    this.riskMemory = 0;
    this.look = null;
    this.alarmSources = [];
    this._zonesLogged = new Set();
    this.trace = trace;
    this.link = new Link(trace, rng);
    this.probeRng = probeRng;
    this.model = model;
    this.monitor = new Monitor();
    this.metrics = baseMetrics();
    this.cache = new Map(); // key -> { quality, at }
    this.outbox = []; // durable write queue (IndexedDB in the browser)
    this.inflight = 0;
    this.parked = []; // reads waiting for the network to come back
    this.locBuffer = [];
    this.analyticsBuffer = 0;
    this.nextLoc = 5;
    this.nextLocFlush = 5;
    this.nextAnalytics = 12;
    this.nextProbe = 0;
    this.mode = MODES.NORMAL;
    this.prepareUntil = -1;
    this.risk = 0;
    this.eta = null;
    this.log = [];
    this.alarms = []; // start times of forecast alerts
    this.ui = { screen: 'list', waiting: false, error: null, banner: null };
    this.nextUpcoming = ORDER_IDS.slice();
    this.nextOutboxId = 1;
    this.retryAt = []; // [time, fn] timers for backoff and local work
  }

  emit(t, kind, text) {
    this.log.push({ t, kind, text, id: this.log.length });
  }

  get lean() {
    return this.mode !== MODES.NORMAL;
  }

  // ---- reads: cache first, then network with adaptive timeout/backoff
  read(t, key, bytes, cb, opts = {}) {
    if (this.cache.has(key) && (!opts.minQuality || this.cache.get(key).quality >= opts.minQuality)) {
      this.metrics.cacheHits++;
      return cb(t);
    }
    const attempt = (now, n) => {
      if (this.monitor.offline) {
        this.parked.push(() => attempt(this.now, n));
        return;
      }
      const rtt = (this.monitor.rtt ?? 300) / 1000;
      const down = this.monitor.down ?? 1000;
      const timeout = Math.min(20, Math.max(3, rtt * 3 + (bytes * 8) / 1000 / down * 2 + (opts.serverTime ?? 0) + 1));
      this.link.send(now, {
        bytes,
        timeout,
        serverTime: opts.serverTime,
        tag: key,
        onOk: () => {
          if (opts.cache !== false) this.cache.set(key, { quality: opts.quality ?? 1, at: this.now });
          cb(this.now);
        },
        onFail: () => {
          const backoff = Math.min(8, 2 ** n);
          this.retryAt.push([this.now + backoff, () => attempt(this.now, n + 1)]);
        },
      });
    };
    attempt(t, 0);
  }

  readAll(t, list, cb) {
    let pending = list.length;
    if (!pending) return cb(t);
    for (const [key, bytes, opts] of list) this.read(t, key, bytes, (now) => --pending === 0 && cb(now), opts);
  }

  // ---- writes: committed locally at once, delivered by the outbox
  enqueue(t, item) {
    this.outbox.push({ ...item, id: this.nextOutboxId++, createdAt: t, attempts: 0, nextTry: t });
  }

  perform(t, action, cb) {
    const ui = this.ui;
    switch (action.type) {
      case 'list':
        return this.read(t, 'orders', Math.round(SIZE.orders * (this.lean ? SIZE.lean : 1)), (now) => cb(now, true), {
          cache: true,
        });
      case 'detail': {
        const id = action.id;
        const lowImg = this.lean || (this.monitor.down ?? 5000) < 2500;
        const list = [
          [`order/${id}`, Math.round(SIZE.order * (this.lean ? SIZE.lean : 1))],
          [`map/${id}`, lowImg ? SIZE.mapLow : SIZE.mapHigh, { quality: lowImg ? 0 : 1 }],
        ];
        // ETA: server API when healthy, on-device estimate when the link is at risk
        if (this.mode === MODES.NORMAL) list.push([`eta/${id}`, SIZE.eta, { serverTime: 0.6, cache: false }]);
        else {
          this.metrics.localCompute++;
          if (!this._localEtaLogged) {
            this.emit(t, 'compute', 'Route ETA now computed on-device instead of calling the server.');
            this._localEtaLogged = true;
          }
        }
        this.nextUpcoming = this.nextUpcoming.filter((x) => x !== id);
        return this.readAll(t, list, (now) => cb(now, true));
      }
      case 'chat':
        this.enqueue(t, { kind: 'chat', bytes: SIZE.chat, priority: 1, label: 'Message' });
        return cb(t + 0.05, true, this.monitor.offline ? 'Message saved, sends when signal returns' : null);
      case 'deliver': {
        const compress = this.lean || (this.monitor.down ?? 5000) < 4000;
        const done = (now) => {
          this.enqueue(now, {
            kind: 'proof',
            bytes: compress ? SIZE.photoLow : SIZE.photoHigh,
            priority: 0,
            label: `Proof of delivery #${action.id}`,
          });
          cb(now, true, this.mode === MODES.NORMAL ? 'Delivered' : 'Delivered. Proof will sync automatically');
        };
        if (compress) {
          this.metrics.localCompute++;
          // on-device photo compression takes a moment of CPU, no network
          this.retryAt.push([t + 0.4, () => done(this.now)]);
        } else done(t);
        return;
      }
      default:
        return cb(t, true);
    }
  }

  drainOutbox(t) {
    if (this.monitor.offline) return;
    const limit = this.mode === MODES.NORMAL ? 4 : 2;
    const maxPriority = this.mode === MODES.DEGRADED ? 1 : 2;
    const ready = this.outbox
      .filter((o) => !o.sending && o.nextTry <= t && o.priority <= maxPriority)
      .sort((a, b) => a.priority - b.priority || a.createdAt - b.createdAt);
    for (const o of ready) {
      if (this.inflight >= limit) break;
      o.sending = true;
      this.inflight++;
      const rtt = (this.monitor.rtt ?? 300) / 1000;
      const down = this.monitor.down ?? 1000;
      this.link.send(t, {
        bytes: o.bytes,
        timeout: Math.min(25, Math.max(4, rtt * 3 + (o.bytes * 8) / 1000 / down * 2 + 1)),
        tag: o.kind,
        onOk: () => {
          this.inflight--;
          this.outbox.splice(this.outbox.indexOf(o), 1);
          const m = this.metrics;
          if (o.kind === 'proof') {
            m.synced++;
            m.syncDelays.push(this.now - o.createdAt);
          }
          if (o.kind === 'location') m.locDelivered += o.points;
          this._drainedSince = (this._drainedSince || 0) + 1;
        },
        onFail: () => {
          this.inflight--;
          o.sending = false;
          o.attempts++;
          o.nextTry = this.now + Math.min(10, 2 ** o.attempts);
        },
      });
    }
  }

  prefetch(t, { refreshList = true, quiet = false } = {}) {
    const ids = this.nextUpcoming.slice(0, 2);
    let n = 0;
    const fetchLow = (key, bytes, opts) => {
      if (this.cache.has(key)) return;
      n++;
      this.link.send(t, {
        bytes,
        timeout: 12,
        tag: `prefetch:${key}`,
        onOk: () => this.cache.set(key, { quality: opts?.quality ?? 1, at: this.now }),
      });
    };
    if (refreshList) this.cache.delete('orders'); // refresh the list while we still can
    fetchLow('orders', Math.round(SIZE.orders * SIZE.lean));
    for (const id of ids) {
      fetchLow(`order/${id}`, Math.round(SIZE.order * SIZE.lean));
      fetchLow(`map/${id}`, SIZE.mapLow, { quality: 0 });
    }
    if (n && !quiet) this.emit(t, 'prefetch', `Prefetching the order list and the next ${ids.length} orders (${ids.map((i) => '#' + i).join(', ')}) for offline use.`);
  }

  updateMode(t) {
    const mon = this.monitor;
    const prev = this.mode;
    if (mon.offline) {
      this.mode = MODES.OFFLINE;
      this.risk = 1;
      this.eta = 0;
    } else if (mon.degradedNow) {
      this.mode = MODES.DEGRADED;
      this.risk = 1;
      this.eta = 0;
    } else {
      // Two independent forecasts, combined as independent evidence:
      //  trend  - the trained model on how the link has been changing
      //  memory - a remembered dead zone coming up on this route
      let m = 0;
      let eta = null;
      if (t >= 10) {
        // warm-up: the model needs ~10 probes of history (same as in training)
        const f = mon.features(t);
        m = predictRisk(this.model, f);
        eta = mon.eta(f);
      }
      const look = this.memory ? this.memory.lookahead(15) : null;
      const z = look ? look.risk : 0;
      this.look = look;
      this.riskTrend = m;
      this.riskMemory = z;
      this.risk = 1 - (1 - m) * (1 - z);
      this.eta = look ? Math.min(eta ?? Infinity, look.ttz) : eta;
      const thr = this.model.threshold;
      this.source = z >= thr && m >= thr ? 'both' : z >= thr ? 'memory' : 'trend';
      if (look && z >= thr && !this._zonesLogged.has(look.zone.start) && this.predictive) {
        this._zonesLogged.add(look.zone.start);
        this.emit(
          t,
          'memory',
          `Route memory: signal died ${look.place} on ${look.zone.seen} of ${look.zone.of} past trips${look.zone.sudden ? ', with no warning' : ''}. Arriving in about ${Math.max(1, Math.round(look.ttz))} s.`,
        );
      }
      if (this.predictive && this.risk >= thr) {
        if (this.mode !== MODES.PREPARE) {
          this.alarms.push(t);
          this.alarmSources.push(this.source);
        }
        this.prepareUntil = t + 8;
        this.mode = MODES.PREPARE;
      } else if (t < this.prepareUntil && prev === MODES.PREPARE) {
        this.mode = MODES.PREPARE;
      } else this.mode = MODES.NORMAL;
    }
    if (prev === this.mode) return;

    const queued = this.outbox.length;
    if (this.mode === MODES.PREPARE) {
      const eta = this.eta && this.eta <= 15 ? `in about ${Math.max(1, Math.round(this.eta))} s` : 'within 15 s';
      if (this.source !== 'memory') this.emit(t, 'forecast', `Signal trend: connection likely to degrade ${eta} (risk ${(this.risk * 100).toFixed(0)}%).`);
      this.prefetch(t);
      if (queued) this.emit(t, 'sync', `Flushing ${queued} queued update${queued > 1 ? 's' : ''} before the signal drops.`);
      this.emit(t, 'adapt', 'Switched to lean payloads, low-res map tiles and 15 s location batching.');
    } else if (this.mode === MODES.DEGRADED) {
      this.emit(t, 'degraded', 'Link degraded. Only critical uploads go out, 2 at a time, everything else waits.');
    } else if (this.mode === MODES.OFFLINE) {
      this.emit(t, 'offline', `Offline. Serving from cache; new work saved to the outbox${queued ? ` (${queued} waiting)` : ''}.`);
    } else if (this.mode === MODES.NORMAL) {
      if (prev === MODES.OFFLINE || prev === MODES.DEGRADED) {
        this.emit(t, 'recover', `Connection back. Syncing ${queued} queued update${queued === 1 ? '' : 's'} and parked requests.`);
      } else this.emit(t, 'normal', 'Forecast clear. Back to full quality and live sync.');
      this._localEtaLogged = false;
    }
  }

  tick(t, dt) {
    this.now = t;
    // 1 Hz probe -> monitor -> forecast -> mode
    if (t >= this.nextProbe) {
      this.nextProbe += 1;
      // position fix (GPS / cell / station beacon), a few metres of noise
      if (this.memory) this.memory.update(t, this.link.sample(t).pos + this.gpsRng.normal() * 0.8);
      const p = simulateProbe(this.link.sample(t), this.probeRng);
      this.monitor.addProbe(Math.floor(t), p.ok, p.rtt, p.kbps);
      if (p.ok) this.link.bytes += SIZE.probe;
      this.updateMode(Math.floor(t));
      if (!this.monitor.offline && this.parked.length) {
        const parked = this.parked;
        this.parked = [];
        parked.forEach((fn) => fn());
      }
    }
    // timers whose time has come
    if (this.retryAt.length) {
      const due = this.retryAt.filter(([at]) => at <= t);
      this.retryAt = this.retryAt.filter(([at]) => at > t);
      due.forEach(([, fn]) => fn());
    }
    // location: every 5 s; sent live when healthy, batched when not
    if (t >= this.nextLoc) {
      this.nextLoc += 5;
      this.metrics.locGenerated++;
      this.locBuffer.push(t);
    }
    const locEvery = this.mode === MODES.NORMAL ? 5 : 15;
    if (t >= this.nextLocFlush && this.locBuffer.length && this.mode !== MODES.OFFLINE) {
      this.nextLocFlush = t + locEvery;
      const n = this.locBuffer.length;
      this.locBuffer = [];
      this.enqueue(t, { kind: 'location', bytes: SIZE.locBase + n * SIZE.locPoint, priority: 1, points: n });
    }
    if (t >= this.nextAnalytics) {
      this.nextAnalytics += 12;
      this.analyticsBuffer++;
      if (this.mode === MODES.NORMAL && this.analyticsBuffer >= 3) {
        this.enqueue(t, { kind: 'analytics', bytes: SIZE.analytics * 0.6 * this.analyticsBuffer, priority: 2 });
        this.analyticsBuffer = 0;
      }
    }
    // while preparing, keep the next two orders topped up in the cache
    if (this.mode === MODES.PREPARE && t >= (this._nextTopUp ?? 0)) {
      this._nextTopUp = t + 3;
      this.prefetch(t, { refreshList: false, quiet: true });
    }
    this.drainOutbox(t);
    this.link.tick(t, dt);

    // announce "caught up" only after a rough patch, not after every routine sync
    if (this.mode === MODES.OFFLINE || this.mode === MODES.DEGRADED) this._roughPatch = true;
    if (this._roughPatch && this._drainedSince && this.mode === MODES.NORMAL && !this.outbox.length) {
      this._roughPatch = false;
      this.emit(t, 'synced', `All caught up. ${this._drainedSince} update${this._drainedSince > 1 ? 's' : ''} delivered to the server.`);
      this._drainedSince = 0;
    } else if (this.mode === MODES.NORMAL && !this.outbox.length) this._drainedSince = 0;

    // banner shown inside the phone
    const pending = this.outbox.filter((o) => o.kind !== 'analytics').length;
    const b = {
      [MODES.NORMAL]: pending ? { tone: 'sync', text: `Syncing ${pending} update${pending > 1 ? 's' : ''}…` } : null,
      [MODES.PREPARE]: this.source === 'memory' && this.riskMemory >= this.model.threshold
        ? { tone: 'memory', text: 'Known dead zone ahead. Next orders saved.' }
        : { tone: 'prepare', text: 'Weak signal ahead. Next orders saved.' },
      [MODES.DEGRADED]: { tone: 'degraded', text: 'Slow connection. Using saved data.' },
      [MODES.OFFLINE]: { tone: 'offline', text: pending ? `No signal. ${pending} update${pending === 1 ? '' : 's'} will sync automatically.` : 'No signal. Working from saved data.' },
    }[this.mode];
    this.ui.banner = b;
    this.ui.outbox = pending;
    if (this.ui.waiting) {
      this.ui.waitLabel = this.monitor.offline ? 'Waiting for signal. This loads automatically.' : 'Loading…';
    }
  }
}
