import { query, send } from './_lib.js';
import { findOrder, leanOrder, ordersPayload } from '../src/shared/data.js';
// GET /api/orders            full list
// GET /api/orders?fields=lean  compact list (what WebPulse asks for when the link is at risk)
// GET /api/orders?id=1041     one order (lean with fields=lean)
export default function handler(req, res) {
  const q = query(req);
  const lean = q.fields === 'lean';
  if (q.id) {
    const o = findOrder(q.id);
    if (!o) return send(res, 404, { error: `No order ${q.id}` });
    return send(res, 200, lean ? leanOrder(o) : o);
  }
  send(res, 200, ordersPayload(lean));
}
