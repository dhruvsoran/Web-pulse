// One WebPulse runtime for the whole console: backend detection, the SDK
// instance, the network path (real or replayed), traffic metering and the
// server's view of what arrived.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { SCENARIOS, scenarioTrace } from '../engine/traces.js';
import { createWebPulse } from '../sdk/webpulse.js';
import { createShaper, fadeTrace } from '../sdk/shaper.js';
import { detectBackend } from '../sdk/mockServer.js';

const slice = (trace, from, to) => trace.slice(from, to).map((s, i) => ({ ...s, t: i }));
export const SOURCES = [
  { id: 'real', label: 'Live network' },
  { id: 'fade', label: 'Signal fade', trace: () => fadeTrace() },
  { id: 'metro', label: 'Metro tunnel', trace: () => slice(scenarioTrace(SCENARIOS[0]), 16, 80) },
  { id: 'stadium', label: 'Stadium congestion', trace: () => slice(scenarioTrace(SCENARIOS[3]), 22, 92) },
];

export const blankMetrics = () => ({ waitMs: 0, stalls: 0, errors: 0, lost: 0, deliveries: 0, cacheHits: 0, localCompute: 0, locationMade: 0, locationSent: 0, analyticsSent: 0 });
const bodySize = (b) => (b == null ? 0 : typeof b === 'string' ? new Blob([b]).size : b.byteLength ?? b.size ?? 0);

const Ctx = createContext(null);
export const usePulse = () => useContext(Ctx);

export function PulseProvider({ children }) {
  const [backend, setBackend] = useState(null);
  const [pstate, setPstate] = useState(null);
  const [server, setServer] = useState(null);
  const [source, setSource] = useState('real');
  const [replay, setReplay] = useState(null);
  const [enabled, setEnabled] = useState(true);
  const [, setVersion] = useState(0);
  const meter = useRef({ bytes: 0 });
  const transportRef = useRef(null);
  const baseRef = useRef(null);
  const pulseRef = useRef(null);
  const metricSets = useRef({ on: blankMetrics(), off: blankMetrics() });

  useEffect(() => {
    let alive = true;
    detectBackend().then((b) => {
      if (!alive) return;
      const metered = async (url, init = {}) => {
        const r = await b.fetch(url, init);
        const buf = await r.arrayBuffer();
        meter.current.bytes += buf.byteLength + bodySize(init.body);
        return new Response(buf, { status: r.status, statusText: r.statusText, headers: r.headers });
      };
      baseRef.current = metered;
      transportRef.current = metered;
      const pulse = createWebPulse({ transport: (...a) => transportRef.current(...a), storageKey: 'webpulse-live' });
      pulse.on('tick', setPstate);
      pulse.prefetchOnRisk(async () => {
        try {
          const list = await (pulse.cachedResponse('/api/orders?fields=lean') || pulse.cachedResponse('/api/orders'))?.json();
          const next = (list || []).slice(0, 2).map((o) => o.id);
          return ['/api/orders?fields=lean', ...next.flatMap((id) => [`/api/orders?id=${id}&fields=lean`, `/api/map?id=${id}&q=low`])];
        } catch {
          return ['/api/orders?fields=lean'];
        }
      });
      pulse.start();
      pulseRef.current = pulse;
      setBackend(b);
    });
    return () => {
      alive = false;
      pulseRef.current?.stop();
    };
  }, []);

  // server-side view, read directly (never through a replayed network)
  useEffect(() => {
    if (!backend) return;
    let stop = false;
    const poll = async () => {
      // each endpoint on its own, so one failing call doesn't blank the panel
      const get = (path) => backend.fetch(`${path}?_=${Date.now()}`).then((r) => (r.ok ? r.json() : Promise.reject(r.status)));
      const [d, s] = await Promise.allSettled([get('/api/deliveries'), get('/api/sync')]);
      if (stop) return;
      setServer((v) => ({
        ...(v || {}),
        ...(d.status === 'fulfilled' ? d.value : {}),
        sync: s.status === 'fulfilled' ? s.value : v?.sync,
        at: Date.now(),
        unreachable: d.status === 'rejected' && s.status === 'rejected',
      }));
    };
    poll();
    const id = setInterval(poll, 2500);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [backend]);

  const pickSource = useCallback((id) => {
    setSource(id);
    const src = SOURCES.find((s) => s.id === id);
    if (!src.trace || !baseRef.current) {
      transportRef.current = baseRef.current;
      setReplay(null);
      return;
    }
    const shaper = createShaper(src.trace(), {
      base: baseRef.current,
      onEnd: () => {
        transportRef.current = baseRef.current;
        setReplay(null);
        setSource('real');
      },
    });
    transportRef.current = shaper;
    setReplay(() => shaper); // a function: wrap so React stores it instead of calling it
  }, []);

  const value = {
    backend,
    pulse: pulseRef.current,
    pstate,
    server,
    source,
    pickSource,
    replay,
    enabled,
    setEnabled,
    meter,
    metricSets,
    getTransport: () => transportRef.current,
    bump: () => setVersion((v) => v + 1),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
