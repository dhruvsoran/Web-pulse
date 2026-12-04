// The real rider app. Every tap makes real HTTP requests to the backend.
// With WebPulse on, they go through the SDK (cache, prefetch, outbox,
// lean payloads, on-device ETA, photo compression). With it off, the app
// behaves like a normal web app: fetch, wait, show an error if it fails.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, CloudOff, Camera, RefreshCw, Radar, Gauge, MapPinned, ChevronLeft, RotateCw } from 'lucide-react';
import { etaMinutes } from '../shared/data.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A proof-of-delivery photo, made on a canvas. Full size or compressed on the device.
function makeProof(orderId, small) {
  const c = document.createElement('canvas');
  c.width = small ? 480 : 1024;
  c.height = small ? 360 : 768;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, c.width, c.height);
  grd.addColorStop(0, '#c9d6e8');
  grd.addColorStop(1, '#8aa1bf');
  g.fillStyle = grd;
  g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < 220; i++) {
    g.fillStyle = `hsla(${(i * 37) % 360},40%,${40 + (i % 40)}%,0.35)`;
    g.fillRect(Math.random() * c.width, Math.random() * c.height, 20 + Math.random() * 120, 20 + Math.random() * 120);
  }
  if (!small) {
    const img = g.getImageData(0, 0, c.width, c.height);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (Math.random() - 0.5) * 26;
      img.data[i] += n;
      img.data[i + 1] += n;
      img.data[i + 2] += n;
    }
    g.putImageData(img, 0, 0);
  }
  g.fillStyle = '#141a22';
  g.font = `bold ${small ? 22 : 44}px sans-serif`;
  g.fillText(`Order #${orderId} delivered`, 24, small ? 48 : 90);
  g.font = `${small ? 16 : 30}px sans-serif`;
  g.fillText(new Date().toLocaleString('en-IN'), 24, small ? 78 : 140);
  return c.toDataURL('image/jpeg', small ? 0.55 : 0.9).split(',')[1];
}

const BANNER = {
  prepare: { Icon: Radar, cls: 'prepare', text: 'Weak signal ahead. Next orders saved.' },
  memory: { Icon: MapPinned, cls: 'memory', text: 'Known dead spot ahead. Next orders saved.' },
  degraded: { Icon: Gauge, cls: 'degraded', text: 'Slow connection. Using saved data.' },
  offline: { Icon: CloudOff, cls: 'offline', text: 'No signal. Working from saved data.' },
};

export default function LiveRider({ pulse, pstate, enabled, getTransport, metrics, onChange }) {
  const [screen, setScreen] = useState('list');
  const [orders, setOrders] = useState(null);
  const [order, setOrder] = useState(null);
  const [map, setMap] = useState(null);
  const [eta, setEta] = useState(null);
  const [busy, setBusy] = useState(null);
  const [toast, setToast] = useState(null);
  const [done, setDone] = useState(() => new Set());
  const [, tick] = useState(0);
  const retryRef = useRef(null);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 200);
    return () => clearInterval(id);
  }, []);

  const bump = useCallback(() => onChange?.({ ...metrics.current }), [metrics, onChange]);
  const startBusy = (label) => {
    const since = performance.now();
    setBusy({ label, since });
    return () => {
      metrics.current.waitMs += performance.now() - since;
      if (performance.now() - since > 2000) metrics.current.stalls++;
      setBusy(null);
      bump();
    };
  };
  const fail = (text, retry) => {
    metrics.current.errors++;
    retryRef.current = retry;
    setToast({ kind: 'error', text, at: Date.now() });
    bump();
  };
  const ok = (text) => setToast({ kind: 'ok', text, at: Date.now() });

  // normal-app request: 15 s timeout, no cache, no retry
  const plainFetch = async (url, init = {}) => {
    const ctrl = new AbortController();
    const kill = setTimeout(() => ctrl.abort(), 15000);
    try {
      const r = await getTransport()(url, { ...init, signal: ctrl.signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r;
    } finally {
      clearTimeout(kill);
    }
  };

  // WebPulse request: cache when the link is bad, wait for signal instead of failing
  const pulseGet = async (urls, setLabel) => {
    for (;;) {
      if (pulse.lean) for (const u of urls) {
        const c = pulse.cachedResponse(u);
        if (c) {
          metrics.current.cacheHits++;
          return c;
        }
      }
      try {
        const r = await pulse.fetch(urls[0]);
        if (r.headers.get('x-webpulse') === 'cache') metrics.current.cacheHits++;
        return r;
      } catch {
        for (const u of urls.slice(1)) {
          const c = pulse.cachedResponse(u);
          if (c) {
            metrics.current.cacheHits++;
            return c;
          }
        }
        setLabel?.('No signal. This loads by itself when the connection is back.');
        await pulse.whenOnline();
        await sleep(800);
      }
    }
  };

  const loadList = async () => {
    setScreen('list');
    const end = startBusy('Loading orders…');
    try {
      if (enabledRef.current) {
        const lean = pulse.lean;
        const urls = lean ? ['/api/orders?fields=lean', '/api/orders'] : ['/api/orders', '/api/orders?fields=lean'];
        const r = await pulseGet(urls, (label) => setBusy((b) => b && { ...b, label }));
        setOrders(await r.json());
      } else {
        setOrders(await (await plainFetch('/api/orders')).json());
      }
    } catch {
      fail("Couldn't load orders. Check your connection and try again.", loadList);
    } finally {
      end();
    }
  };

  const openOrder = async (id) => {
    setScreen('detail');
    setOrder(null);
    setMap(null);
    setEta(null);
    const end = startBusy('Loading order…');
    try {
      if (enabledRef.current) {
        const lean = pulse.lean;
        const setLabel = (label) => setBusy((b) => b && { ...b, label });
        const oUrls = lean ? [`/api/orders?id=${id}&fields=lean`, `/api/orders?id=${id}`] : [`/api/orders?id=${id}`, `/api/orders?id=${id}&fields=lean`];
        const mUrls = lean ? [`/api/map?id=${id}&q=low`, `/api/map?id=${id}&q=high`] : [`/api/map?id=${id}&q=high`, `/api/map?id=${id}&q=low`];
        const [o, m] = await Promise.all([pulseGet(oUrls, setLabel).then((r) => r.json()), pulseGet(mUrls, setLabel).then(async (r) => ({ svg: await r.text() }))]);
        setOrder(o);
        setMap({ src: `data:image/svg+xml;utf8,${encodeURIComponent(m.svg)}`, low: m.svg.length < 20000, kb: Math.round(m.svg.length / 1024) });
        if (pulse.lean) {
          metrics.current.localCompute++;
          setEta({ ...etaMinutes(o), computedOn: 'device' });
        } else {
          try {
            setEta(await (await pulse.fetch(`/api/eta?id=${id}`, {}, { cache: false })).json());
          } catch {
            metrics.current.localCompute++;
            setEta({ ...etaMinutes(o), computedOn: 'device' });
          }
        }
      } else {
        const [o, svg, e] = await Promise.all([
          plainFetch(`/api/orders?id=${id}`).then((r) => r.json()),
          plainFetch(`/api/map?id=${id}&q=high`).then((r) => r.text()),
          plainFetch(`/api/eta?id=${id}`).then((r) => r.json()),
        ]);
        setOrder(o);
        setMap({ src: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`, low: false, kb: Math.round(svg.length / 1024) });
        setEta(e);
      }
    } catch {
      fail("Couldn't load this order. Check your connection and try again.", () => openOrder(id));
    } finally {
      end();
    }
  };

  const deliver = async (id) => {
    const small = enabledRef.current && pulse.lean;
    const end = startBusy(enabledRef.current ? 'Saving proof…' : 'Uploading proof photo…');
    const proof = makeProof(id, small);
    const body = JSON.stringify({ orderId: id, proof, quality: small ? 'compressed on device' : 'original', createdAt: new Date().toISOString() });
    try {
      if (enabledRef.current) {
        pulse.enqueue({ url: '/api/deliveries', body, priority: 'critical', meta: { orderId: id, kind: 'proof' } });
        ok(pulse.state.mode === 'normal' ? 'Delivered.' : 'Delivered. Proof will sync automatically.');
      } else {
        await plainFetch('/api/deliveries', { method: 'POST', body, headers: { 'content-type': 'application/json' } });
        ok('Delivered.');
      }
      metrics.current.deliveries++;
      setDone((d) => new Set(d).add(id));
      end();
      await sleep(900);
      loadList();
    } catch {
      end();
      fail('Upload failed. The proof photo was not saved. Try again.', () => deliver(id));
    }
  };

  // background sync: location every 5 s, analytics every 10 s
  useEffect(() => {
    let loc = [];
    let ana = [];
    let lastFlush = Date.now();
    const post = async (kind, items) => {
      try {
        await plainFetch('/api/sync', { method: 'POST', body: JSON.stringify({ kind, items }), headers: { 'content-type': 'application/json' } });
        metrics.current[`${kind}Sent`] += items.length;
      } catch {
        metrics.current.lost += items.length;
      }
      bump();
    };
    const id = setInterval(() => {
      const s = pulse.state;
      const point = s.fix ? { lat: s.fix.lat, lng: s.fix.lng, at: Date.now() } : { lat: 28.9845 + Math.random() * 0.001, lng: 77.7064 + Math.random() * 0.001, at: Date.now() };
      metrics.current.locationMade++;
      if (!enabledRef.current) {
        post('location', [point]);
        if (metrics.current.locationMade % 2 === 0) post('analytics', [{ ev: 'screen_view', at: Date.now() }]);
        return;
      }
      loc.push(point);
      if (metrics.current.locationMade % 2 === 0) ana.push({ ev: 'screen_view', at: Date.now() });
      const every = s.mode === 'normal' ? 5000 : 15000;
      if (s.mode !== 'offline' && Date.now() - lastFlush >= every - 100) {
        pulse.enqueue({ url: '/api/sync', body: { kind: 'location', items: loc }, priority: 'normal', meta: { kind: 'location', n: loc.length } });
        loc = [];
        lastFlush = Date.now();
      }
      if (s.mode === 'normal' && ana.length >= 3) {
        pulse.enqueue({ url: '/api/sync', body: { kind: 'analytics', items: ana }, priority: 'low', meta: { kind: 'analytics', n: ana.length } });
        ana = [];
      }
    }, 5000);
    const off = pulse.on('synced', (item) => {
      if (item.meta?.kind === 'location') metrics.current.locationSent += item.meta.n;
      bump();
    });
    return () => {
      clearInterval(id);
      off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pulse]);

  useEffect(() => {
    loadList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  const mode = pstate?.mode ?? 'normal';
  const bannerKey = enabled && mode !== 'normal' ? (mode === 'prepare' && pstate.riskMemory >= pstate.riskTrend ? 'memory' : mode) : null;
  const banner = bannerKey ? BANNER[bannerKey] : null;
  const showToast = toast && Date.now() - toast.at < (toast.kind === 'error' ? 6000 : 2200);
  const waitFor = busy ? (performance.now() - busy.since) / 1000 : 0;
  const list = (orders || []).filter((o) => !done.has(o.id)).slice(0, 6);
  const pending = enabled ? (pstate?.outbox ?? 0) : 0;

  return (
    <div className="phone phone--live">
      <div className="phone__notch" />
      <div className="phone__screen">
        <div className="phone__status">
          <span className="num">{new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false })}</span>
          <span style={{ fontSize: 11 }}>{mode === 'offline' ? 'No signal' : pstate?.rtt ? `${Math.round(pstate.rtt)} ms` : ''}</span>
        </div>
        <div className="phone__bar">
          {screen === 'detail' ? (
            <button className="phone__back" onClick={loadList} aria-label="Back to orders"><ChevronLeft /> Orders</button>
          ) : (
            <span className="phone__app">Rider</span>
          )}
          {pending > 0 ? <span className="outbox num">{pending} to sync</span> : <span style={{ fontSize: 12, color: '#6a7482' }}>{metrics.current.deliveries} delivered</span>}
        </div>
        <AnimatePresence initial={false}>
          {banner && (
            <motion.div key={bannerKey} className={`banner banner--${banner.cls}`} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
              <banner.Icon /> {banner.text}
            </motion.div>
          )}
          {enabled && mode === 'normal' && pending > 0 && (
            <motion.div key="sync" className="banner banner--sync" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
              <RefreshCw /> Syncing {pending} saved update{pending > 1 ? 's' : ''}…
            </motion.div>
          )}
        </AnimatePresence>

        <div className="phone__body">
          {screen === 'list' && (
            <div>
              {list.map((o, i) => (
                <button className="order order--tap" key={o.id} onClick={() => openOrder(o.id)}>
                  <div className="order__id">#{String(o.id).slice(-2)}</div>
                  <div style={{ textAlign: 'left' }}>
                    <div className="order__name">{o.name}</div>
                    <div className="order__meta">{o.area}</div>
                  </div>
                  <span className={`order__tag ${i === 0 ? 'order__tag--next' : ''}`}>{i === 0 ? 'Next' : `₹${o.total}`}</span>
                </button>
              ))}
              {!list.length && !busy && <p className="phone__empty">No orders loaded. Pull to refresh when you have signal.</p>}
            </div>
          )}
          {screen === 'detail' && order && (
            <div>
              <div className={`map ${map?.low ? 'map--low' : ''}`}>
                {map && <img src={map.src} alt={`Route to ${order.name}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
                {map && <span className="map__q">{map.low ? `Low-res map, ${map.kb} KB` : `Full map, ${map.kb} KB`}</span>}
              </div>
              <div className="pcard">
                <b>{order.name}</b>
                {order.address}
                <div className="pcard__row">
                  <span>Order #{order.id}, ₹{order.total}</span>
                  <span>
                    {eta ? `ETA ${eta.minutes} min` : '…'} {eta?.computedOn === 'device' && <span className="chip">on-device</span>}
                  </span>
                </div>
              </div>
              <button className="cta" onClick={() => deliver(order.id)}><Camera size={14} style={{ verticalAlign: -2, marginRight: 6 }} />Take photo and mark delivered</button>
            </div>
          )}

          <AnimatePresence>
            {busy && waitFor > 0.3 && (
              <motion.div className="overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <div>
                  <div className="spinner" />
                  <div className="overlay__label">{busy.label}</div>
                  <div className="overlay__time num">{waitFor.toFixed(1)} s</div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          <AnimatePresence>
            {showToast && (
              <motion.div key={toast.at} className={`toast toast--${toast.kind}`} initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }}>
                {toast.kind === 'error' ? <AlertTriangle /> : <CheckCircle2 />}
                <span style={{ flex: 1 }}>{toast.text}</span>
                {toast.kind === 'error' && retryRef.current && (
                  <button className="toast__retry" onClick={() => { setToast(null); retryRef.current(); }}><RotateCw size={13} /> Retry</button>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
