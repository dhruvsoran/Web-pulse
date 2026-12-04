// In-browser stand-in for the API, used only when no backend answers
// (for example the single-file preview). Same routes, same data, same
// responses as api/*.js, but nothing leaves the browser.
import { etaMinutes, findOrder, leanOrder, mapSvg, ordersPayload } from '../shared/data.js';

const store = { deliveries: [], sync: { location: 0, analytics: 0, batches: 0 } };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function readBody(init) {
  const raw = init.body instanceof Uint8Array || init.body instanceof ArrayBuffer ? new Uint8Array(init.body) : new TextEncoder().encode(init.body || '');
  const gz = String(init.headers?.['x-webpulse-encoding'] || '').includes('gzip');
  const bytes = gz ? new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) : raw;
  const text = new TextDecoder().decode(bytes);
  return { text, wireBytes: raw.byteLength, compressed: gz };
}

export async function mockFetch(url, init = {}) {
  const u = new URL(url, location.href);
  const q = Object.fromEntries(u.searchParams);
  const route = u.pathname.replace(/^.*\/api\//, '');
  await wait(12 + Math.random() * 20);
  switch (route) {
    case 'ping':
      return json({ ok: 1, t: Date.now(), mock: true });
    case 'speed': {
      const kb = Math.min(512, Math.max(4, Number(q.kb) || 64));
      const buf = new Uint8Array(kb * 1024);
      crypto.getRandomValues(buf.subarray(0, Math.min(buf.length, 65536)));
      await wait(kb / 4); // pretend roughly 32 Mbps
      return new Response(buf, { headers: { 'content-type': 'application/octet-stream' } });
    }
    case 'orders': {
      const lean = q.fields === 'lean';
      if (q.id) {
        const o = findOrder(q.id);
        return o ? json(lean ? leanOrder(o) : o) : json({ error: 'not found' }, 404);
      }
      return json(ordersPayload(lean));
    }
    case 'map':
      return new Response(mapSvg(Number(q.id) || 1041, q.q === 'low' ? 'low' : 'high'), { headers: { 'content-type': 'image/svg+xml' } });
    case 'eta': {
      const o = findOrder(q.id);
      await wait(350);
      return o ? json({ id: o.id, ...etaMinutes(o), computedOn: 'server' }) : json({ error: 'not found' }, 404);
    }
    case 'deliveries': {
      if ((init.method || 'GET') === 'GET') return json({ storage: 'in-browser demo server', total: store.deliveries.length, items: store.deliveries.slice(0, 15) });
      const b = await readBody(init);
      const d = JSON.parse(b.text);
      const rec = {
        orderId: Number(d.orderId),
        wireBytes: b.wireBytes,
        rawBytes: new TextEncoder().encode(b.text).length,
        compressed: b.compressed,
        proofBytes: Math.round((d.proof.length * 3) / 4),
        quality: d.quality || 'original',
        createdAt: d.createdAt,
        queuedMs: Math.max(0, Date.now() - new Date(d.createdAt).getTime()),
        receivedAt: new Date().toISOString(),
      };
      store.deliveries.unshift(rec);
      return json({ ok: true, receipt: rec }, 201);
    }
    case 'sync': {
      if ((init.method || 'GET') === 'GET') return json(store.sync);
      const d = JSON.parse((await readBody(init)).text);
      store.sync[d.kind] = (store.sync[d.kind] || 0) + d.items.length;
      store.sync.batches++;
      return json({ ok: true, received: d.items.length });
    }
    default:
      return json({ error: 'No such route' }, 404);
  }
}

// Use the real backend when it answers, otherwise the in-browser one.
// A network error means "offline right now", not "no backend": keep the real one.
export async function detectBackend(base = '') {
  const real = { real: true, fetch: (...a) => fetch(...a) };
  const mock = { real: false, fetch: mockFetch };
  if (typeof location !== 'undefined' && location.protocol === 'file:') return mock;
  let r;
  try {
    const ctrl = new AbortController();
    const kill = setTimeout(() => ctrl.abort(), 4000);
    r = await fetch(`${base}/api/ping?_=${Date.now()}`, { cache: 'no-store', signal: ctrl.signal });
    clearTimeout(kill);
  } catch {
    return real;
  }
  try {
    const j = await r.json();
    return j.ok ? real : mock;
  } catch {
    return mock;
  }
}
