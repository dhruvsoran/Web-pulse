import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import zlib from 'node:zlib';
import orders from '../api/orders.js';
import deliveries from '../api/deliveries.js';
import speed from '../api/speed.js';

function call(handler, { method = 'GET', url, body, headers = {} }) {
  const req = Readable.from(body ? [body] : []);
  Object.assign(req, { method, url, headers });
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      headers: {},
      setHeader(k, v) { this.headers[k] = v; },
      end(data) { resolve({ status: this.statusCode, headers: this.headers, body: data }); },
    };
    handler(req, res);
  });
}

test('lean order list is much smaller than the full one', async () => {
  const full = await call(orders, { url: '/api/orders' });
  const lean = await call(orders, { url: '/api/orders?fields=lean' });
  assert.equal(full.status, 200);
  assert.ok(lean.body.length * 5 < full.body.length);
});

test('speed endpoint returns the requested size, uncached', async () => {
  const r = await call(speed, { url: '/api/speed?kb=16' });
  assert.equal(r.body.length, 16 * 1024);
  assert.equal(r.headers['cache-control'], 'no-store');
});

test('deliveries accept gzip-compressed uploads and record them', async () => {
  const payload = JSON.stringify({ orderId: 1042, proof: 'A'.repeat(4000), quality: 'compressed on device', createdAt: new Date(Date.now() - 5000).toISOString() });
  const gz = zlib.gzipSync(payload);
  const r = await call(deliveries, { method: 'POST', url: '/api/deliveries', body: gz, headers: { 'x-webpulse-encoding': 'gzip' } });
  assert.equal(r.status, 201);
  const receipt = JSON.parse(r.body).receipt;
  assert.equal(receipt.compressed, true);
  assert.ok(receipt.wireBytes < receipt.rawBytes);
  assert.ok(receipt.queuedMs >= 5000);
  const list = JSON.parse((await call(deliveries, { url: '/api/deliveries' })).body);
  assert.ok(list.items.some((d) => d.orderId === 1042));
});
