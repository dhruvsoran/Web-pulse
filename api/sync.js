import { methodNotAllowed, readBody, send } from './_lib.js';
import { addSync, syncTotals } from './_store.js';
// POST { kind: 'location' | 'analytics', items: [...] } batched background sync
export default async function handler(req, res) {
  if (req.method === 'GET') {
    try {
      return send(res, 200, await syncTotals());
    } catch (e) {
      return send(res, 503, { error: `Storage unavailable: ${e.message}` });
    }
  }
  if (req.method !== 'POST') return methodNotAllowed(res);
  try {
    const d = (await readBody(req)).json();
    if (!['location', 'analytics'].includes(d.kind) || !Array.isArray(d.items)) return send(res, 400, { error: 'kind and items[] required' });
    await addSync(d.kind, d.items.length);
    send(res, 200, { ok: true, received: d.items.length });
  } catch (e) {
    send(res, 400, { error: e.message });
  }
}
