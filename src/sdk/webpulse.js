// WebPulse SDK: predictive network awareness for any web app.
//
//   const pulse = createWebPulse();
//   pulse.prefetchOnRisk(() => ['/api/orders?fields=lean', `/api/orders?id=${nextId}`]);
//   pulse.on('mode', (mode) => (document.body.dataset.network = mode));
//   pulse.enqueue({ url: '/api/deliveries', body: JSON.stringify(proof), priority: 'critical' });
//   const orders = await (await pulse.fetch('/api/orders')).json();   // cache when offline
//   pulse.start();
//
// Modes: 'normal' | 'prepare' | 'degraded' | 'offline'
// Events: 'mode' (mode, prev), 'tick' (state), 'forecast' (state), 'synced' (item, response),
//         'prefetched' (urls), 'zone' (lookahead)
import defaultModel from '../engine/model.json';
import { Monitor, predictRisk } from '../engine/monitor.js';
import { RouteMemory } from '../engine/memory.js';
import { GeoMemory } from '../engine/geomemory.js';

const PRIORITY = { critical: 0, normal: 1, low: 2 };

const store = {
  read(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : fallback;
    } catch {
      return fallback;
    }
  },
  write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false; // storage full or blocked: keep working in memory
    }
  },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function gzip(text) {
  if (typeof CompressionStream === 'undefined') return null;
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function createWebPulse({
  model = defaultModel,
  base = '',
  probePath = '/api/ping',
  speedPath = '/api/speed',
  interval = 1000,
  speedEvery = 12, // seconds between throughput tests when the link is at risk (x4 when stable)
  storageKey = 'webpulse',
  routeMemory = null, // { zones, stops } for apps with a fixed route
  geoMinTrips = 2, // remembered dead spots need this many separate trips
  transport = (...a) => fetch(...a),
  minRttMs = 30, // sub-30 ms differences carry no signal
} = {}) {
  const mon = new Monitor();
  const routeMem = routeMemory ? new RouteMemory(routeMemory.zones, routeMemory.stops) : null;
  const geo = new GeoMemory(store.read(`${storageKey}:geo`, {}), { minTrips: geoMinTrips });
  const tripId = `${new Date().toISOString().slice(0, 16)}-${Math.random().toString(36).slice(2, 6)}`;
  const listeners = {};
  const memCache = new Map(); // url -> { body, type, at }
  let outbox = store.read(`${storageKey}:outbox`, []).map((o) => ({ ...o, sending: false }));
  let prefetchFn = null;
  let timer = null;
  let probing = false;
  let prepareUntil = -1;
  let send = transport;
  let geoWatch = null;
  let track = []; // recent fixes { t, lat, lng, acc }
  let lastSpeedAt = -999;
  let measured = null; // { kbps, t }
  let recording = null;
  const t0 = performance.now();
  const conn = typeof navigator !== 'undefined' ? navigator.connection : null;
  const nowS = () => (performance.now() - t0) / 1000;

  const state = {
    mode: 'normal',
    risk: 0,
    riskTrend: 0,
    riskMemory: 0,
    eta: null,
    look: null,
    rtt: null,
    down: null,
    measuredKbps: null,
    probes: 0,
    failures: 0,
    calibrating: true,
    outbox: outbox.length,
    cached: 0,
    fix: null,
    geoZones: geo.zones.length,
    geoCells: Object.keys(geo.cells).length,
    recording: false,
    recorded: 0,
    history: [],
  };

  const emit = (ev, ...args) => (listeners[ev] || []).forEach((cb) => cb(...args));
  const saveOutbox = () => {
    store.write(`${storageKey}:outbox`, outbox.map(({ sending, ...o }) => o));
    state.outbox = outbox.length;
  };

  async function timed(url, init, timeoutMs) {
    const ctrl = new AbortController();
    const kill = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      return await send(url, { ...init, signal: ctrl.signal });
    } finally {
      clearTimeout(kill);
    }
  }

  // Timeout that follows the link: patient when slow, quick to give up when dead
  const adaptiveTimeout = (bytes = 20000) => {
    const rtt = state.rtt ?? 300;
    const kbps = state.down ?? 1000;
    return Math.min(25000, Math.max(3000, rtt * 4 + ((bytes * 8) / kbps) * 2 + 1500));
  };

  // ---------------------------------------------------------------- cache
  const cacheKey = (url) => `${storageKey}:c:${url}`;
  function cachePut(url, body, type) {
    const entry = { body, type, at: Date.now() };
    memCache.set(url, entry);
    if (body.length < 250000) store.write(cacheKey(url), entry);
    state.cached = memCache.size;
  }
  function cacheGet(url) {
    if (memCache.has(url)) return memCache.get(url);
    const e = store.read(cacheKey(url), null);
    if (e) memCache.set(url, e);
    return e;
  }
  const fromCache = (e) => new Response(e.body, { headers: { 'content-type': e.type || 'text/plain', 'x-webpulse': 'cache' } });

  // ------------------------------------------------------------- prefetch
  async function prefetch() {
    if (!prefetchFn) return;
    const urls = ((await prefetchFn(state)) || []).filter((u) => !memCache.has(u));
    if (!urls.length) return;
    emit('prefetched', urls);
    await Promise.all(
      urls.map(async (u) => {
        try {
          const r = await timed(base + u, {}, adaptiveTimeout());
          if (r.ok) cachePut(u, await r.text(), r.headers.get('content-type'));
        } catch {
          /* best effort */
        }
      }),
    );
    emit('tick', snapshot());
  }

  // --------------------------------------------------------------- outbox
  let draining = false;
  async function drain() {
    if (draining || state.mode === 'offline' || !outbox.length) return;
    draining = true;
    try {
      const max = state.mode === 'degraded' ? PRIORITY.normal : PRIORITY.low;
      const ready = outbox.filter((o) => o.priority <= max && (o.nextTry ?? 0) <= Date.now());
      ready.sort((a, b) => a.priority - b.priority || a.at - b.at);
      const batch = ready.slice(0, state.mode === 'normal' ? 4 : 2);
      await Promise.all(
        batch.map(async (item) => {
          try {
            // compress on the device when the link is at risk or the body is big
            const shouldZip = item.compress === true || (item.compress === 'auto' && (state.mode !== 'normal' || item.body.length > 30000));
            const zipped = shouldZip ? await gzip(item.body) : null;
            const headers = { ...(item.headers || {}), ...(zipped ? { 'content-type': 'application/octet-stream', 'x-webpulse-encoding': 'gzip' } : { 'content-type': 'application/json' }) };
            const r = await timed(base + item.url, { method: item.method, body: zipped || item.body, headers }, adaptiveTimeout(zipped ? zipped.length : item.body.length));
            if (!r.ok && r.status >= 500) throw new Error(`HTTP ${r.status}`);
            outbox = outbox.filter((o) => o.id !== item.id);
            emit('synced', item, r);
          } catch {
            item.attempts = (item.attempts || 0) + 1;
            item.nextTry = Date.now() + Math.min(10000, 1000 * 2 ** item.attempts);
          }
        }),
      );
      saveOutbox();
    } finally {
      draining = false;
    }
  }

  // -------------------------------------------------------- measurements
  async function speedTest() {
    lastSpeedAt = nowS();
    const prev = measured?.kbps ?? state.down ?? 2000;
    const kb = prev > 8000 ? 96 : prev > 1500 ? 48 : 16;
    const start = performance.now();
    try {
      const r = await timed(`${base}${speedPath}?kb=${kb}&_=${Date.now()}`, { cache: 'no-store' }, Math.max(4000, adaptiveTimeout(kb * 1024)));
      const buf = await r.arrayBuffer();
      const ms = Math.max(1, performance.now() - start - (state.rtt ?? 0) * 0.8);
      measured = { kbps: Math.min(100000, (buf.byteLength * 8) / ms), t: nowS() };
      state.measuredKbps = measured.kbps;
    } catch {
      /* counts as a failed probe through the ping loop */
    }
  }

  function setMode(next, t) {
    const prev = state.mode;
    if (prev === next) return;
    state.mode = next;
    if (next === 'prepare') {
      prefetch();
      drain();
    }
    emit('mode', next, prev, t);
  }

  const snapshot = () => ({ ...state, history: [...state.history] });

  async function probe() {
    if (probing) return;
    probing = true;
    const t = Math.floor(nowS());
    let ok = false;
    let rtt = null;
    const offlineFlag = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (!offlineFlag) {
      const start = performance.now();
      try {
        const r = await timed(`${base}${probePath}?_=${Date.now()}`, { cache: 'no-store' }, 2500);
        await r.arrayBuffer();
        rtt = Math.max(minRttMs, performance.now() - start);
        ok = rtt < 2500;
      } catch {
        ok = false;
      }
    }
    // bandwidth: fresh speed test first, then the browser's hint.
    // Tests run every speedEvery s while at risk, 4x less often on a stable link.
    const every = state.mode === 'normal' && state.risk < model.threshold / 2 ? speedEvery * 4 : speedEvery;
    const fresh = measured && nowS() - measured.t < every + 4 ? measured.kbps : null;
    const kbps = ok ? fresh ?? (conn?.downlink ? conn.downlink * 1000 : null) : null;
    mon.addProbe(t, ok, rtt, kbps);
    state.probes++;
    if (!ok) state.failures++;
    state.calibrating = state.probes < 10;

    // where are we, and is a remembered dead spot coming up?
    const fix = track[track.length - 1];
    const fixFresh = fix && nowS() - fix.t < 10;
    state.fix = fixFresh ? fix : null;

    if (mon.offline) setMode('offline', t);
    else if (mon.degradedNow) setMode('degraded', t);
    else {
      let m = 0;
      let eta = null;
      if (!state.calibrating) {
        const f = mon.features(t);
        m = predictRisk(model, f);
        eta = mon.eta(f);
      }
      const look = (routeMem?.lookahead(15)) || (fixFresh ? geo.lookahead(track, 15) : null);
      if (look && !state.look) emit('zone', look);
      state.look = look;
      const z = look ? look.risk : 0;
      state.riskTrend = m;
      state.riskMemory = z;
      state.risk = 1 - (1 - m) * (1 - z);
      state.eta = look ? Math.min(eta ?? Infinity, look.ttz) : eta;
      if (state.risk >= model.threshold) {
        prepareUntil = t + 8;
        setMode('prepare', t);
        emit('forecast', snapshot());
      } else if (!(state.mode === 'prepare' && t < prepareUntil)) setMode('normal', t);
    }
    if (state.mode === 'offline' || state.mode === 'degraded') {
      state.risk = 1;
      state.eta = 0;
      // learn: this place had no usable connection on this trip
      if (fixFresh && (!fix.acc || fix.acc < 150)) {
        geo.mark(fix, tripId);
        store.write(`${storageKey}:geo`, geo.cells);
        state.geoZones = geo.zones.length;
        state.geoCells = Object.keys(geo.cells).length;
      }
    }
    state.rtt = mon.rtt;
    state.down = mon.down;
    state.history.push({ t, rtt: ok ? rtt : null, risk: state.risk, mode: state.mode });
    if (state.history.length > 90) state.history.shift();
    if (recording) {
      recording.samples.push({
        t,
        at: Date.now(),
        ok,
        rtt: ok ? Math.round(rtt) : null,
        kbps: fresh ? Math.round(fresh) : null,
        hint: conn?.downlink ? conn.downlink * 1000 : null,
        lat: fixFresh ? fix.lat : null,
        lng: fixFresh ? fix.lng : null,
        acc: fixFresh ? fix.acc : null,
        mode: state.mode,
        risk: Math.round(state.risk * 1000) / 1000,
      });
      state.recorded = recording.samples.length;
    }
    if (state.mode !== 'offline' && nowS() - lastSpeedAt >= every) speedTest();
    drain();
    probing = false;
    emit('tick', snapshot());
  }

  function onFix(p) {
    track.push({ t: nowS(), lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy });
    track = track.filter((f) => nowS() - f.t < 30);
  }

  return {
    get state() {
      return snapshot();
    },
    get lean() {
      return state.mode !== 'normal';
    },
    start() {
      if (timer) return;
      probe();
      timer = setInterval(probe, interval);
      if (typeof window !== 'undefined') window.addEventListener('online', probe);
    },
    stop() {
      clearInterval(timer);
      timer = null;
      if (geoWatch != null) navigator.geolocation.clearWatch(geoWatch);
      geoWatch = null;
    },
    on(ev, cb) {
      (listeners[ev] ||= []).push(cb);
      return () => (listeners[ev] = listeners[ev].filter((x) => x !== cb));
    },
    // Swap the network path, e.g. to replay a bad trip over real requests
    setTransport(fn) {
      send = fn || transport;
    },
    // URLs to fetch ahead of a forecast drop (called on entering prepare)
    prefetchOnRisk(fn) {
      prefetchFn = fn;
    },
    // Writes that must not be lost: stored on the device, sent by priority,
    // gzip-compressed on the device when the link is at risk
    enqueue({ url, method = 'POST', body, headers, priority = 'normal', compress = 'auto', meta }) {
      const item = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, url, method, body: typeof body === 'string' ? body : JSON.stringify(body), headers, priority: PRIORITY[priority] ?? 1, compress, at: Date.now(), meta };
      outbox.push(item);
      saveOutbox();
      drain();
      emit('tick', snapshot());
      return item.id;
    },
    get outbox() {
      return outbox.map(({ body, ...o }) => ({ ...o, bytes: body.length }));
    },
    // Reads: cache first when the link is bad, adaptive timeout otherwise,
    // cache as a fallback when the network fails
    async fetch(url, init = {}, { cache = true } = {}) {
      const hit = cache ? cacheGet(url) : null;
      // link down or slow: answer from cache; preparing: a recent copy is good enough
      if (hit && (state.mode === 'offline' || state.mode === 'degraded' || (state.mode === 'prepare' && Date.now() - hit.at < 120000))) return fromCache(hit);
      try {
        const r = await timed(base + url, init, adaptiveTimeout());
        if (r.ok && cache && (!init.method || init.method === 'GET')) {
          const body = await r.clone().text();
          cachePut(url, body, r.headers.get('content-type'));
        }
        return r;
      } catch (e) {
        if (hit) return fromCache(hit);
        throw e;
      }
    },
    cached: (url) => !!cacheGet(url),
    // The cached copy of a URL as a Response, or null
    cachedResponse(url) {
      const e = cacheGet(url);
      return e ? fromCache(e) : null;
    },
    // Resolves when the connection is usable again
    async whenOnline() {
      while (state.mode === 'offline') await sleep(500);
    },
    // Route Memory inputs: a number (route progress) or { lat, lng }
    position(pos) {
      if (typeof pos === 'number') routeMem?.update(nowS(), pos);
      else onFix({ coords: { latitude: pos.lat, longitude: pos.lng, accuracy: pos.acc ?? 20 } });
    },
    enableGeolocation(onError) {
      if (!navigator.geolocation || geoWatch != null) return false;
      geoWatch = navigator.geolocation.watchPosition(onFix, (e) => onError?.(e), { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 });
      return true;
    },
    setGeoMinTrips(n) {
      geo.minTrips = n;
      state.geoZones = geo.zones.length;
    },
    forgetPlaces() {
      geo.cells = {};
      store.write(`${storageKey}:geo`, {});
      state.geoZones = 0;
      state.geoCells = 0;
    },
    // Trip recorder: real per-second readings to replay in the lab
    record(on) {
      if (on) recording = { version: 1, startedAt: new Date().toISOString(), device: navigator.userAgent, samples: [] };
      state.recording = !!on;
      if (!on) {
        const out = recording;
        recording = null;
        return out;
      }
      return null;
    },
  };
}
