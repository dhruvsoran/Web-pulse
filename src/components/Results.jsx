import { motion } from 'framer-motion';
import { Download } from 'lucide-react';
import benchmark from '../engine/benchmark.json';

const { rows: BENCH, forecast: FORECAST } = benchmark;

const METRICS = [
  ['deliveries', 'Deliveries completed', 'higher', (v) => v.toFixed(0)],
  ['waitTotal', 'Blocking wait', 'lower', (v) => `${v.toFixed(0)} s`],
  ['p95Wait', 'p95 action latency', 'lower', (v) => `${v.toFixed(1)} s`],
  ['errors', 'Error screens shown', 'lower', (v) => v.toFixed(0)],
  ['locDeliveredPct', 'Location delivery rate', 'higher', (v) => `${v.toFixed(0)}%`],
  ['dataMB', 'Data transferred', 'lower', (v) => `${v.toFixed(2)} MB`],
];

function delta(a, b, better) {
  if (a === 0 && b === 0) return { text: 'same', good: true };
  if (a === 0) return { text: better === 'higher' ? 'new' : `+${b.toFixed(0)}`, good: better === 'higher' };
  const pct = ((b - a) / a) * 100;
  const good = better === 'higher' ? pct >= 0 : pct <= 0;
  return { text: `${pct > 0 ? '+' : ''}${pct.toFixed(0)}%`, good };
}

export default function Results({ report }) {
  const { standard: s, pulse: p, prediction: pr } = report;
  const abl = BENCH.filter((r) => r.scenario === report.scenario);
  const fc = FORECAST.find((f) => f.scenario === report.scenario);
  const download = () => {
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `webpulse-report-${report.scenario}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <motion.section className="card results" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }} aria-label="Run results">
      <div className="results__head">
        <div>
          <h3 className="results__title">Results: {report.name}</h3>
          <p className="results__sub">
            {Math.round(report.seconds / 60)}-minute run, identical network and user actions for both clients.{report.memoryOn ? '' : ' Route Memory disabled.'}
          </p>
        </div>
        <button className="btn btn--small" onClick={download}>
          <Download /> Export JSON
        </button>
      </div>

      <div className="compare">
        {METRICS.map(([k, label, better, fmt, sub], i) => {
          const a = s[k];
          const b = p[k];
          const max = Math.max(a, b, 1e-6);
          const d = delta(a, b, better);
          return (
            <div className="compare__row" key={k}>
              <div className="compare__label">
                {label}
                <small>{better === 'higher' ? 'Higher is better' : 'Lower is better'}</small>
              </div>
              <div className="compare__bars">
                <div className="barrow">
                  <motion.div className="bar bar--std" initial={{ width: 0 }} animate={{ width: `${Math.max(1, (a / max) * 72)}%` }} transition={{ delay: 0.1 + i * 0.06, duration: 0.6 }} />
                  <span className="num">Standard {fmt(a)}</span>
                </div>
                <div className="barrow">
                  <motion.div className="bar bar--pulse" initial={{ width: 0 }} animate={{ width: `${Math.max(1, (b / max) * 72)}%` }} transition={{ delay: 0.15 + i * 0.06, duration: 0.6 }} />
                  <span className="num" style={{ color: 'var(--ink)' }}>WebPulse {fmt(b)}</span>
                </div>
              </div>
              <div className="compare__delta num" style={{ color: d.good ? 'var(--clear)' : 'var(--degraded)' }}>{d.text}</div>
            </div>
          );
        })}
      </div>

      <div className="fsum">
        <div className="fs">
          <div className="fs__v num">{pr.caught}/{pr.events}</div>
          <div className="fs__l">Degradations anticipated (≥ 2 s lead)</div>
        </div>
        <div className="fs">
          <div className="fs__v num">{pr.avgLead.toFixed(0)} s</div>
          <div className="fs__l">Mean lead time</div>
        </div>
        <div className="fs">
          <div className="fs__v num">{pr.falseAlarms}</div>
          <div className="fs__l">False alarms</div>
        </div>
        <div className="fs">
          <div className="fs__v num">{p.pendingSync}</div>
          <div className="fs__l">Proofs pending at end of run</div>
        </div>
      </div>

      {abl.length > 0 && (
        <div style={{ marginTop: 30 }}>
          <h3 className="results__title" style={{ fontSize: 22 }}>Layer contribution</h3>
          <p className="results__sub" style={{ marginBottom: 6 }}>
            Benchmark mean of 5 seeded runs. Each column adds one layer.
            {fc && ` Anticipated: ${fc.trendCaught}/${fc.events} with trend only, ${fc.fullCaught}/${fc.events} with Route Memory.`}
          </p>
          <div className="scroll">
            <table className="table num">
              <thead>
                <tr><th>Metric</th><th>Standard</th><th>Reactive offline-first</th><th>+ Trend forecast</th><th>+ Route Memory</th></tr>
              </thead>
              <tbody>
                {abl.filter((r) => ['deliveries', 'waitTotal', 'p95Wait', 'stalls', 'dataMB'].includes(r.k)).map((r) => {
                  const best = r.better === 'higher' ? Math.max(r.standard, r.reactive, r.trend, r.pulse) : Math.min(r.standard, r.reactive, r.trend, r.pulse);
                  const dp = r.k === 'dataMB' ? 2 : r.k === 'waitTotal' ? 0 : 1;
                  return (
                    <tr key={r.k}>
                      <td>{r.label}</td>
                      {['standard', 'reactive', 'trend', 'pulse'].map((c) => (
                        <td key={c} className={r[c] === best ? 'win' : ''}>{r[c].toFixed(dp)}</td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </motion.section>
  );
}
