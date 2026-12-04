// Small helpers so every route works the same on Vercel, `vite dev` and `vite preview`.
import zlib from 'node:zlib';

export const query = (req) => Object.fromEntries(new URL(req.url, 'http://local').searchParams);

export function send(res, status, body, type = 'application/json; charset=utf-8', headers = {}) {
  res.statusCode = status;
  res.setHeader('content-type', type);
  res.setHeader('cache-control', 'no-store');
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

// Raw body, gunzipped when the client compressed it on the device.
export async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(typeof c === 'string' ? Buffer.from(c) : c);
  let raw = Buffer.concat(chunks);
  if (!raw.length && req.body != null) raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body));
  const compressed = String(req.headers['x-webpulse-encoding'] || '').includes('gzip');
  const text = compressed ? zlib.gunzipSync(raw).toString('utf8') : raw.toString('utf8');
  return { text, json: () => JSON.parse(text || '{}'), wireBytes: raw.length, compressed };
}

export const methodNotAllowed = (res) => send(res, 405, { error: 'Method not allowed' });
