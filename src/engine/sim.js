// Runs the standard app and the WebPulse app side by side on the same
// network trace with the same rider behaviour, and scores both.
import { createRng } from './rng.js';
import { scenarioTrace, buildTrace, routeStops, routeLength } from './traces.js';
import { learnZones, RouteMemory } from './memory.js';
import { Rider, StandardClient, PulseClient } from './clients.js';

// Past trips on the same route: same places, different timing and noise.
export function pastTrips(scenario, n = 3) {
  return Array.from({ length: n }, (_, d) => buildTrace(scenario.segments, scenario.seed * 1000 + (d + 1) * 101, { jitter: 0.2 }));
}

export function createSim({ scenario, model, seed = 1, dt = 0.1, predictive = true, memory = true }) {
  const custom = scenario.custom; // a recorded trip (see realtrip.js)
  const route = !!scenario.route;
  const trace = custom ? custom.trace : scenarioTrace(scenario, route ? { jitter: 0.1 } : {});
  const stops = custom ? custom.stops : routeStops(scenario);
  const zones = custom
    ? route && custom.past.length ? learnZones(custom.past, Math.min(2, custom.past.length), 60) : []
    : route ? learnZones(pastTrips(scenario)) : [];
  const mem = route && memory ? new RouteMemory(zones, stops) : null;
  const standard = new StandardClient(trace, createRng(seed * 13 + 1));
  const pulse = new PulseClient(trace, createRng(seed * 13 + 1), model, createRng(seed * 13 + 5), { predictive, memory: mem });
  const riders = [new Rider(standard, createRng(seed * 31 + 7)), new Rider(pulse, createRng(seed * 31 + 7))];
  const history = [];
  const duration = trace.length;
  let t = 0;
  let lastSecond = -1;

  const sim = {
    scenario,
    trace,
    standard,
    pulse,
    history,
    duration,
    stops,
    zones,
    memoryOn: !!mem,
    routeLength: custom ? custom.length : routeLength(scenario),
    get t() {
      return t;
    },
    get done() {
      return t >= duration;
    },
    step() {
      if (t >= duration) return;
      standard.tick(t, dt);
      pulse.tick(t, dt);
      riders.forEach((r) => r.tick(t));
      const sec = Math.floor(t);
      if (sec !== lastSecond) {
        lastSecond = sec;
        const s = trace[sec];
        history.push({
          t: sec,
          rtt: s.rtt,
          down: s.down,
          offline: s.offline,
          degraded: s.degraded,
          zone: s.zone,
          obsRtt: pulse.monitor.rtt,
          obsDown: pulse.monitor.down,
          risk: pulse.risk,
          riskTrend: pulse.riskTrend,
          riskMemory: pulse.riskMemory,
          pos: s.pos,
          eta: pulse.eta,
          mode: pulse.mode,
        });
      }
      t = Math.round((t + dt) * 1000) / 1000;
    },
    advance(seconds) {
      const target = Math.min(duration, t + seconds);
      while (t < target - 1e-9) sim.step();
    },
    runToEnd() {
      while (t < duration) sim.step();
      return sim.report();
    },
    report() {
      return buildReport(sim);
    },
  };
  return sim;
}

const pct = (arr, p) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};

function clientReport(c) {
  const m = c.metrics;
  return {
    deliveries: m.deliveries,
    synced: m.synced,
    pendingSync: m.deliveries - m.synced,
    waitTotal: m.waitTotal,
    avgWait: m.actions ? m.waitTotal / m.actions : 0,
    p95Wait: pct(m.waits, 0.95),
    stalls: m.stalls,
    errors: m.errors,
    dataMB: c.link.bytes / 1e6,
    failedRequests: c.link.failed,
    locDeliveredPct: m.locGenerated ? (100 * m.locDelivered) / m.locGenerated : 100,
    cacheHits: m.cacheHits,
    localCompute: m.localCompute,
    actions: m.actions,
  };
}

// An onset counts as "warned" if the app was in prepare mode at some point
// 2-15 s before it. Lead time runs from the start of that prepare episode.
export function predictionStats(trace, history) {
  const onsets = [];
  for (let i = 1; i < trace.length; i++) if (trace[i].degraded && !trace[i - 1].degraded) onsets.push(i);
  const mode = (t) => history[t]?.mode;
  const episodes = [];
  for (let t = 0; t < history.length; t++) {
    if (mode(t) === 'prepare' && mode(t - 1) !== 'prepare') episodes.push({ start: t, end: t });
    if (mode(t) === 'prepare') episodes[episodes.length - 1].end = t;
  }
  const leads = [];
  let missed = 0;
  for (const o of onsets) {
    const ep = episodes.filter((e) => e.start <= o - 2 && e.end >= o - 15).pop();
    if (ep) leads.push(Math.min(30, o - ep.start));
    else missed++;
  }
  const falseAlarms = episodes.filter((e) => !onsets.some((o) => o > e.start && o <= e.end + 20)).length;
  return {
    events: onsets.length,
    caught: leads.length,
    missed,
    avgLead: leads.length ? leads.reduce((x, y) => x + y, 0) / leads.length : 0,
    alarms: episodes.length,
    falseAlarms,
    onsets,
  };
}

function buildReport(sim) {
  const s = clientReport(sim.standard);
  const p = clientReport(sim.pulse);
  return {
    scenario: sim.scenario.id,
    name: sim.scenario.name,
    seconds: sim.duration,
    standard: s,
    pulse: p,
    prediction: predictionStats(sim.trace, sim.history),
    memoryOn: sim.memoryOn,
  };
}
