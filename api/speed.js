import { randomBytes } from 'node:crypto';
import { query, send } from './_lib.js';
// Incompressible payload of ?kb= kilobytes for real throughput measurement.
export default function handler(req, res) {
  const kb = Math.min(512, Math.max(4, Number(query(req).kb) || 64));
  send(res, 200, randomBytes(kb * 1024), 'application/octet-stream', { 'x-bytes': String(kb * 1024) });
}
