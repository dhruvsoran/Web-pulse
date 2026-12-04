import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Monitor, predictRisk } from '../src/engine/monitor.js';
import { buildTrace, SCENARIOS, isDegraded } from '../src/engine/traces.js';
import { learnZones, RouteMemory } from '../src/engine/memory.js';
import { GeoMemory } from '../src/engine/geomemory.js';
import { createSim } from '../src/engine/sim.js';
import { tripToTrace, tripsToScenario, pathOf } from '../src/engine/realtrip.js';

const model = JSON.parse(readFileSync(new URL('../src/engine/model.json', import.meta.url)));

function riskOver(samples) {
  const mon = new Monitor();
  let r = 0;
  samples.forEach((s, t) => {
    mon.addProbe(t, true, s.rtt, s.kbps);
    if (t >= 10) r = predictRisk(model, mon.features(t));
  });
  return r;
}

test('a steady link stays below the action threshold', () => {
  const steady = Array.from({ length: 30 }, () => ({ rtt: 60, kbps: 9000 }));
  assert.ok(riskOver(steady) < model.threshold);
});

test('a fading link crosses the threshold before it is degraded', () => {
  const fading = Array.from({ length: 30 }, (_, i) => ({ rtt: i < 15 ? 60 : 60 * 1.18 ** (i - 15), kbps: i < 15 ? 9000 : 9000 * 0.8 ** (i - 15) }));
  const last = fading[fading.length - 1];
  assert.ok(!isDegraded({ ...last, down: last.kbps, offline: false }), 'still usable at the end');
  assert.ok(riskOver(fading) >= model.threshold);
});

test('route memory keeps zones seen on at least 2 of 3 trips', () => {
  const mk = (deadFrom) => Array.from({ length: 100 }, (_, t) => ({ t, pos: t, degraded: t >= deadFrom && t < deadFrom + 10, zone: 'outage' }));
  const zones = learnZones([mk(40), mk(42), mk(80)]);
  assert.equal(zones.length, 1);
  assert.equal(zones[0].seen, 2);
  const mem = new RouteMemory(zones, []);
  for (let t = 0; t <= 30; t++) mem.update(t, t);
  const look = mem.lookahead(15);
  assert.ok(look && look.ttz > 5 && look.ttz <= 15);
});

test('geo memory warns when heading toward a known dead spot', () => {
  const g = new GeoMemory({}, { minTrips: 2 });
  const spot = { lat: 28.99, lng: 77.70 };
  g.mark(spot, 'trip-a');
  g.mark(spot, 'trip-b');
  // moving north toward it at ~11 m/s, starting ~110 m south
  const track = Array.from({ length: 6 }, (_, i) => ({ t: i, lat: spot.lat - 0.001 + i * 0.0001, lng: spot.lng }));
  const look = g.lookahead(track, 15);
  assert.ok(look, 'expected a warning');
  assert.ok(look.ttz <= 10);
  assert.equal(new GeoMemory({}, { minTrips: 2 }).lookahead(track), null);
});

test('WebPulse beats the standard app on the metro commute', () => {
  const r = createSim({ scenario: SCENARIOS[0], model, seed: 2 }).runToEnd();
  assert.ok(r.pulse.waitTotal < r.standard.waitTotal / 2);
  assert.ok(r.pulse.deliveries > r.standard.deliveries);
  assert.equal(r.pulse.errors, 0);
});

test('recorded trips become replayable traces with route positions', () => {
  const mkTrip = (offset, deadAt) => ({
    startedAt: `2026-12-0${offset}T09:00:00Z`,
    samples: Array.from({ length: 120 }, (_, t) => ({
      t,
      ok: !(t >= deadAt && t < deadAt + 12),
      rtt: 80,
      kbps: t % 12 === 0 ? 6000 : null,
      lat: 28.98 + t * 0.0001,
      lng: 77.7,
    })),
  });
  const trips = [mkTrip(1, 60), mkTrip(2, 61), mkTrip(3, 62)];
  assert.ok(pathOf(trips[0]));
  const trace = tripToTrace(trips[2], pathOf(trips[0]));
  assert.equal(trace.filter((s) => s.offline).length, 12);
  assert.ok(trace[100].pos > trace[10].pos);
  const sc = tripsToScenario(trips);
  const sim = createSim({ scenario: sc, model });
  assert.equal(sim.zones.length, 1, 'the shared dead spot is learned');
  const rep = sim.runToEnd();
  assert.ok(rep.prediction.caught >= 1, 'prepared before the remembered dead spot');
});

test('the custom trace builder honours jitter but keeps places fixed', () => {
  const segs = SCENARIOS[0].segments;
  const a = buildTrace(segs, 5, { jitter: 0.2 });
  const b = buildTrace(segs, 6, { jitter: 0.2 });
  const firstDead = (tr) => tr.find((s) => s.offline);
  assert.notEqual(firstDead(a).t, firstDead(b).t);
  assert.ok(Math.abs(firstDead(a).pos - firstDead(b).pos) < 1);
});
