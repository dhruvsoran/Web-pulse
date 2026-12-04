import { methodNotAllowed, readBody, send } from './_lib.js';
import { addDelivery, listDeliveries, storageKind } from './_store.js';
// POST proof of delivery (optionally gzip-compressed on the device); GET recent receipts.
export default async function handler(req, res) {
  if (req.method === 'GET') {
    try {
      return send(res, 200, { storage: storageKind(), ...(await listDeliveries()) });
    } catch (e) {
      return send(res, 503, { storage: storageKind(), error: `Storage unavailable: ${e.message}` });
    }
  }
  if (req.method !== 'POST') return methodNotAllowed(res);
  try {
    const body = await readBody(req);
    const d = body.json();
    if (!d.orderId || !d.proof) return send(res, 400, { error: 'orderId and proof are required' });
    const rec = {
      orderId: Number(d.orderId),
      wireBytes: body.wireBytes,
      rawBytes: Buffer.byteLength(body.text),
      compressed: body.compressed,
      proofBytes: Math.round((d.proof.length * 3) / 4),
      quality: d.quality || 'original',
      createdAt: d.createdAt || new Date().toISOString(),
      queuedMs: d.createdAt ? Math.max(0, Date.now() - new Date(d.createdAt).getTime()) : 0,
    };
    await addDelivery(rec);
    send(res, 201, { ok: true, receipt: rec });
  } catch (e) {
    send(res, 400, { error: `Could not read upload: ${e.message}` });
  }
}
