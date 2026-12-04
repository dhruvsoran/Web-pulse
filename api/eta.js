import { query, send } from './_lib.js';
import { etaMinutes, findOrder } from '../src/shared/data.js';
// Server-side ETA ("routing engine"). WebPulse runs the same function on
// the device when the link is at risk instead of waiting on this call.
export default async function handler(req, res) {
  const o = findOrder(query(req).id);
  if (!o) return send(res, 404, { error: 'Unknown order' });
  await new Promise((r) => setTimeout(r, 350)); // routing engine work
  send(res, 200, { id: o.id, ...etaMinutes(o), computedOn: 'server' });
}
