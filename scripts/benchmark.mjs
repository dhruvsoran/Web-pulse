// Headless benchmark: every scenario x several seeds, standard vs WebPulse.
//   node scripts/benchmark.mjs   -> prints a table, writes docs/benchmark.md
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { SCENARIOS } from '../src/engine/traces.js';
import { createSim } from '../src/engine/sim.js';

const model = JSON.parse(readFileSync(new URL('../src/engine/model.json', import.meta.url)));
const SEEDS = [1, 2, 3, 4, 5];
const KEYS = [
  ['deliveries', 'Deliveries completed', 'higher', 1],
  ['waitTotal', 'Time stuck waiting (s)', 'lower', 0],
  ['p95Wait', 'p95 wait per action (s)', 'lower', 1],
  ['stalls', 'Actions stalled > 2 s', 'lower', 1],
  ['errors', 'Error screens shown', 'lower', 1],
  ['failedRequests', 'Failed network requests', 'lower', 1],
  ['locDeliveredPct', 'Location updates delivered (%)', 'higher', 0],
  ['dataMB', 'Data used (MB)', 'lower', 2],
];

const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const rows = [];
const forecastRows = [];
const lines = ['# WebPulse benchmark', '', `Average of ${SEEDS.length} seeded runs per scenario. Same network trace and same rider behaviour for every column. Each column adds one layer to the one before it.`, ''];

for (const sc of SCENARIOS) {
  const reps = SEEDS.map((seed) => createSim({ scenario: sc, model, seed }).runToEnd());
  // Ablations: same runtime with forecasting off (reacts only once degraded),
  // and with the trend model but no Route Memory.
  const reactive = SEEDS.map((seed) => createSim({ scenario: sc, model, seed, predictive: false }).runToEnd());
  const trendOnly = SEEDS.map((seed) => createSim({ scenario: sc, model, seed, memory: false }).runToEnd());
  const agg = (side, k) => avg(reps.map((r) => r[side][k]));
  const aggR = (k) => avg(reactive.map((r) => r.pulse[k]));
  const aggT = (k) => avg(trendOnly.map((r) => r.pulse[k]));
  lines.push(`## ${sc.name}`, '', '| Metric | Standard app | Reactive offline-first | + signal-trend forecast | + Route Memory (full WebPulse) | Full vs standard |', '|---|---:|---:|---:|---:|---:|');
  console.log(`\n${sc.name}`);
  for (const [k, label, better, dp] of KEYS) {
    const a = agg('standard', k);
    const b = agg('pulse', k);
    const change = a === 0 ? (b === 0 ? 0 : 100) : ((b - a) / a) * 100;
    const sign = change > 0 ? '+' : '';
    const r = aggR(k);
    const tr = aggT(k);
    lines.push(`| ${label} | ${a.toFixed(dp)} | ${r.toFixed(dp)} | ${tr.toFixed(dp)} | ${b.toFixed(dp)} | ${sign}${change.toFixed(0)}% |`);
    console.log(`  ${label.padEnd(34)} ${a.toFixed(dp).padStart(8)} ${r.toFixed(dp).padStart(8)} ${tr.toFixed(dp).padStart(8)} ${b.toFixed(dp).padStart(8)}  ${sign}${change.toFixed(0)}%`);
    rows.push({ scenario: sc.id, k, label, standard: a, reactive: r, trend: tr, pulse: b, better });
  }
  const prT = trendOnly.map((r) => r.prediction);
  const caughtT = prT.reduce((x, y) => x + y.caught, 0);
  const pr = reps.map((r) => r.prediction);
  const caught = pr.reduce((x, y) => x + y.caught, 0);
  const events = pr.reduce((x, y) => x + y.events, 0);
  const lead = avg(pr.filter((x) => x.caught).map((x) => x.avgLead));
  const fa = avg(pr.map((x) => x.falseAlarms));
  const pending = avg(reps.map((r) => r.pulse.pendingSync));
  forecastRows.push({ scenario: sc.id, events, trendCaught: caughtT, fullCaught: caught, lead });
  lines.push('', `Prepared 2 s or more ahead of ${caughtT}/${events} slowdowns with the trend model alone, ${caught}/${events} with Route Memory added (average head start ${lead.toFixed(0)} s, ${fa.toFixed(1)} unneeded preparations per run). Proof photos still waiting to sync at the end: ${pending.toFixed(1)}.`, '');
  console.log(`  forecast: trend ${caughtT}/${events}, full ${caught}/${events} warned, ${lead.toFixed(1)}s lead, ${fa.toFixed(1)} false alarms/run, pending ${pending.toFixed(1)}`);
}

mkdirSync('docs', { recursive: true });
writeFileSync('docs/benchmark.md', lines.join('\n'));
writeFileSync('src/engine/benchmark.json', JSON.stringify({ rows, forecast: forecastRows }, null, 1));
