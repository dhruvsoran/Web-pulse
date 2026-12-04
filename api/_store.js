// Storage: Neon Postgres when DATABASE_URL is set, otherwise in memory.
// (In-memory data lives as long as the server instance does: fine for a demo.)
const mem = (globalThis.__webpulseStore ||= { deliveries: [], sync: { location: 0, analytics: 0, batches: 0 } });
let sqlPromise = null;

async function db() {
  if (!process.env.DATABASE_URL) return null;
  sqlPromise ||= (async () => {
    const { neon } = await import('@neondatabase/serverless');
    const sql = neon(process.env.DATABASE_URL);
    // Two cold functions can race on the first "create table"; Postgres then
    // reports a duplicate type. The table exists either way, so ignore that.
    const ensure = async (q) => {
      try {
        await q();
      } catch (e) {
        if (!/already exists|duplicate key/i.test(String(e?.message))) throw e;
      }
    };
    await ensure(() => sql`create table if not exists wp_deliveries (
      id serial primary key, order_id int, wire_bytes int, raw_bytes int, compressed boolean,
      proof_bytes int, quality text, created_at timestamptz, received_at timestamptz default now(), queued_ms int)`);
    await ensure(() => sql`create table if not exists wp_sync (kind text primary key, items int default 0, batches int default 0)`);
    return sql;
  })().catch((e) => {
    sqlPromise = null; // never cache a failed setup; the next request retries
    throw e;
  });
  return sqlPromise;
}

export const storageKind = () => (process.env.DATABASE_URL ? 'Neon Postgres' : 'in-memory');

export async function addDelivery(rec) {
  const sql = await db();
  if (sql) {
    await sql`insert into wp_deliveries (order_id, wire_bytes, raw_bytes, compressed, proof_bytes, quality, created_at, queued_ms)
      values (${rec.orderId}, ${rec.wireBytes}, ${rec.rawBytes}, ${rec.compressed}, ${rec.proofBytes}, ${rec.quality}, ${rec.createdAt}, ${rec.queuedMs})`;
    return;
  }
  mem.deliveries.unshift({ ...rec, receivedAt: new Date().toISOString() });
  mem.deliveries.length = Math.min(mem.deliveries.length, 200);
}

export async function listDeliveries(limit = 15) {
  const sql = await db();
  if (sql) {
    const rows = await sql`select * from wp_deliveries order by id desc limit ${limit}`;
    const [{ count }] = await sql`select count(*)::int as count from wp_deliveries`;
    return {
      total: count,
      items: rows.map((r) => ({ orderId: r.order_id, wireBytes: r.wire_bytes, rawBytes: r.raw_bytes, compressed: r.compressed, proofBytes: r.proof_bytes, quality: r.quality, createdAt: r.created_at, receivedAt: r.received_at, queuedMs: r.queued_ms })),
    };
  }
  return { total: mem.deliveries.length, items: mem.deliveries.slice(0, limit) };
}

export async function addSync(kind, items) {
  const sql = await db();
  if (sql) {
    await sql`insert into wp_sync (kind, items, batches) values (${kind}, ${items}, 1)
      on conflict (kind) do update set items = wp_sync.items + ${items}, batches = wp_sync.batches + 1`;
    return;
  }
  mem.sync[kind] = (mem.sync[kind] || 0) + items;
  mem.sync.batches++;
}

export async function syncTotals() {
  const sql = await db();
  if (sql) {
    const rows = await sql`select * from wp_sync`;
    const out = { location: 0, analytics: 0, batches: 0 };
    for (const r of rows) {
      out[r.kind] = r.items;
      out.batches += r.batches;
    }
    return out;
  }
  return { ...mem.sync };
}
