import { query, send } from './_lib.js';
import { mapSvg } from '../src/shared/data.js';
// GET /api/map?id=1041&q=high|low  map tile; "low" is a fraction of the size
export default function handler(req, res) {
  const q = query(req);
  send(res, 200, mapSvg(Number(q.id) || 1041, q.q === 'low' ? 'low' : 'high'), 'image/svg+xml');
}
