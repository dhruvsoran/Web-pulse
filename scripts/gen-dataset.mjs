// Generates the training/evaluation dataset for the connectivity predictor.
// Uses the exact same trace generator, probe model and feature code as the
// app, so the trained model sees the same inputs in production.
//
//   node scripts/gen-dataset.mjs  ->  ml/dataset.csv
import { writeFileSync, mkdirSync } from 'node:fs';
import { buildTrace, randomSegments, SCENARIOS, scenarioTrace } from '../src/engine/traces.js';
import { Monitor, FEATURES, simulateProbe } from '../src/engine/monitor.js';
import { createRng } from '../src/engine/rng.js';

const HORIZON = 15; // seconds ahead we try to forecast
const rows = [];

function addTrace(traceId, split, trace, seed) {
  const rng = createRng(seed);
  const mon = new Monitor();
  for (let t = 0; t < trace.length; t++) {
    const p = simulateProbe(trace[t], rng);
    mon.addProbe(t, p.ok, p.rtt, p.kbps);
    if (t < 10 || t + HORIZON >= trace.length) continue;
    const f = mon.features(t);
    let onsetIn = -1;
    for (let k = 1; k <= HORIZON; k++) {
      if (trace[t + k].degraded) {
        onsetIn = k;
        break;
      }
    }
    // The model only has a job while things still look fine
    const curOk = !trace[t].degraded && !mon.degradedNow ? 1 : 0;
    rows.push([traceId, split, t, ...FEATURES.map((n) => f[n].toFixed(5)), trace[t].degraded ? 1 : 0, curOk, onsetIn > 0 ? 1 : 0, onsetIn]);
  }
}

for (let i = 1; i <= 700; i++) {
  addTrace(`r${i}`, i <= 550 ? 'train' : 'test', buildTrace(randomSegments(i), i), i + 1000);
}
for (const sc of SCENARIOS) addTrace(sc.id, 'scenario', scenarioTrace(sc), sc.seed + 500);

mkdirSync('ml', { recursive: true });
const header = ['trace', 'split', 't', ...FEATURES, 'degraded', 'cur_ok', 'label', 'onset_in'];
writeFileSync('ml/dataset.csv', [header.join(','), ...rows.map((r) => r.join(','))].join('\n'));
console.log(`wrote ml/dataset.csv with ${rows.length} rows`);
