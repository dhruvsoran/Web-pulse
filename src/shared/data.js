// Shared by the real API (api/*.js), the in-browser demo server and the
// rider app, so on-device computation gives exactly what the server does.
import { createRng } from '../engine/rng.js';

const NAMES = ['Aarav Mehta', 'Diya Sharma', 'Kabir Rao', 'Ishita Verma', 'Rohan Gupta', 'Meera Iyer', 'Arjun Nair', 'Sara Khan', 'Vivaan Joshi', 'Ananya Das', 'Kunal Bhatia', 'Riya Kapoor'];
const AREAS = ['Shastri Nagar', 'Begum Bridge', 'Civil Lines', 'Pallavpuram', 'Abu Lane', 'Garh Road', 'Kanker Khera', 'Modipuram', 'Jagriti Vihar', 'Ganga Nagar', 'Saket', 'Brahmpuri'];
const ITEMS = ['Atta 5 kg', 'Basmati rice 1 kg', 'Toor dal 1 kg', 'Mustard oil 1 L', 'Milk 1 L', 'Paneer 200 g', 'Tea 500 g', 'Sugar 1 kg', 'Bread', 'Eggs, 12', 'Onions 2 kg', 'Tomatoes 1 kg', 'Curd 400 g', 'Biscuits', 'Detergent 1 kg'];
export const DEPOT = { lat: 28.9845, lng: 77.7064, name: 'Begum Bridge depot' };

function makeOrder(id) {
  const r = createRng(id * 97);
  const items = Array.from({ length: r.int(3, 7) }, () => ({ name: r.pick(ITEMS), qty: r.int(1, 3), price: r.int(30, 450) }));
  return {
    id,
    name: NAMES[id % NAMES.length],
    area: AREAS[(id * 7) % AREAS.length],
    address: `House ${r.int(1, 240)}, Block ${String.fromCharCode(65 + r.int(0, 7))}, ${AREAS[(id * 7) % AREAS.length]}, Meerut`,
    phone: `+91 9${r.int(100000000, 999999999)}`,
    lat: DEPOT.lat + r.range(-0.04, 0.04),
    lng: DEPOT.lng + r.range(-0.05, 0.05),
    items,
    total: items.reduce((a, b) => a + b.qty * b.price, 0),
    paid: r.chance(0.6),
    notes: r.pick(['Ring the bell twice.', 'Leave with the guard.', 'Call on arrival.', 'Second floor, no lift.', 'Back gate, near the temple.']),
    // the "heavy" part of a typical order payload: full status history
    history: Array.from({ length: 14 }, (_, i) => ({
      at: `2026-12-0${1 + (i % 3)}T${String(8 + i).padStart(2, '0')}:${String(r.int(0, 59)).padStart(2, '0')}:00+05:30`,
      status: ['created', 'packed', 'assigned', 'picked', 'en route', 'note added'][i % 6],
      by: r.pick(['system', 'store', 'dispatcher', 'rider']),
      detail: 'Status change recorded by the dispatch service with audit metadata for compliance.',
    })),
  };
}

export const ORDERS = Array.from({ length: 24 }, (_, i) => makeOrder(1041 + i));
export const findOrder = (id) => ORDERS.find((o) => o.id === Number(id));

// Lean field set used when the link is at risk: a fraction of the bytes.
export const leanOrder = (o) => ({ id: o.id, name: o.name, area: o.area, address: o.address, lat: o.lat, lng: o.lng, total: o.total, paid: o.paid, notes: o.notes, items: o.items.length });

export function ordersPayload(lean) {
  return lean ? ORDERS.map(leanOrder) : ORDERS;
}

// Distance and ETA: identical on server and device.
export function haversineKm(a, b) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
export function etaMinutes(order, from = DEPOT) {
  const km = haversineKm(from, order) * 1.35; // road factor
  return { km: Math.round(km * 10) / 10, minutes: Math.max(3, Math.round((km / 18) * 60 + 2)) };
}

// Map tile as SVG. "high" draws every building; "low" only the roads.
export function mapSvg(id, quality = 'high') {
  const r = createRng(Number(id) * 131);
  const W = 400;
  const H = 300;
  const parts = [`<rect width="${W}" height="${H}" fill="#e3e8ef"/>`];
  if (quality === 'high') {
    for (let i = 0; i < 900; i++) {
      const x = r.range(0, W).toFixed(1);
      const y = r.range(0, H).toFixed(1);
      const w = r.range(4, 14).toFixed(1);
      const h = r.range(4, 14).toFixed(1);
      const c = r.pick(['#d5dce6', '#cdd5e0', '#d9e0e9', '#cfe7d6']);
      parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1.5" fill="${c}" stroke="#c3ccd8" stroke-width="0.4"/>`);
    }
  }
  const roads = [40, 110, 170, 240].map((y) => y + r.range(-10, 10));
  const cols = [60, 150, 250, 340].map((x) => x + r.range(-12, 12));
  roads.forEach((y, i) => parts.push(`<line x1="0" x2="${W}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#fff" stroke-width="${i === 1 ? 9 : 5}"/>`));
  cols.forEach((x, i) => parts.push(`<line y1="0" y2="${H}" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" stroke="#fff" stroke-width="${i === 2 ? 9 : 5}"/>`));
  const pts = [[20, 280], [cols[1], roads[3]], [cols[2], roads[2]], [cols[2] + 40, roads[1]], [cols[3], roads[0] + 12]];
  parts.push(`<polyline points="${pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="#0f8a7e" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`);
  parts.push(`<circle cx="20" cy="280" r="8" fill="#141a22" stroke="#fff" stroke-width="3"/>`);
  const [px, py] = pts[4];
  parts.push(`<path d="M${px.toFixed(1)},${py.toFixed(1)} m0,-2 c-8,-12 -15,-15 -15,-24 a15,15 0 0 1 30,0 c0,9 -7,12 -15,24z" fill="#e5484d"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice">${parts.join('')}</svg>`;
}
