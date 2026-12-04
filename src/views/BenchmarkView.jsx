import benchmark from '../engine/benchmark.json';
import { SCENARIOS } from '../engine/traces.js';
import { PageHead } from '../components/ui.jsx';

const { rows: BENCH, forecast: FORECAST } = benchmark;
const KEYS = ['deliveries', 'waitTotal', 'p95Wait', 'stalls', 'errors', 'failedRequests', 'locDeliveredPct', 'dataMB'];
const DP = { deliveries: 1, waitTotal: 0, p95Wait: 1, stalls: 1, errors: 1, failedRequests: 1, locDeliveredPct: 0, dataMB: 2 };
const LABEL = {
  deliveries: 'Deliveries',
  waitTotal: 'Blocking wait (s)',
  p95Wait: 'p95 action latency (s)',
  stalls: 'Actions stalled > 2 s',
  errors: 'Error screens',
  failedRequests: 'Failed requests',
  locDeliveredPct: 'Location delivery (%)',
  dataMB: 'Data (MB)',
};

export default function BenchmarkView() {
  return (
    <div className="page">
      <PageHead title="Benchmark" sub="Mean of 5 seeded runs per network profile. Each column adds one layer to the previous one. Reproduce with npm run benchmark." />

      <div className="card pad">
        <h3>Anticipation coverage</h3>
        <div className="scroll">
          <table className="table num">
            <thead>
              <tr><th>Profile</th><th>Degradations</th><th>Trend only</th><th>Trend + Route Memory</th><th>Mean lead</th></tr>
            </thead>
            <tbody>
              {FORECAST.map((f) => (
                <tr key={f.scenario}>
                  <td>{SCENARIOS.find((s) => s.id === f.scenario).name}</td>
                  <td>{f.events}</td>
                  <td>{Math.round((100 * f.trendCaught) / f.events)}%</td>
                  <td className={f.fullCaught > f.trendCaught ? 'win' : ''}>{Math.round((100 * f.fullCaught) / f.events)}%</td>
                  <td>{f.lead.toFixed(0)} s</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {SCENARIOS.map((sc) => (
        <div className="card pad" key={sc.id}>
          <div className="card__head">
            <h3>{sc.name}</h3>
            <span className="muted small">{sc.route ? sc.route.kind : 'Stationary'}</span>
          </div>
          <div className="scroll">
            <table className="table num">
              <thead>
                <tr><th>Metric</th><th>Standard</th><th>Reactive offline-first</th><th>+ Trend forecast</th><th>+ Route Memory</th><th>Change</th></tr>
              </thead>
              <tbody>
                {KEYS.map((k) => {
                  const r = BENCH.find((x) => x.scenario === sc.id && x.k === k);
                  const best = r.better === 'higher' ? Math.max(r.standard, r.reactive, r.trend, r.pulse) : Math.min(r.standard, r.reactive, r.trend, r.pulse);
                  const ch = r.standard ? ((r.pulse - r.standard) / r.standard) * 100 : 0;
                  const good = r.better === 'higher' ? ch >= 0 : ch <= 0;
                  return (
                    <tr key={k}>
                      <td>{LABEL[k]}</td>
                      {['standard', 'reactive', 'trend', 'pulse'].map((c) => (
                        <td key={c} className={r[c] === best ? 'win' : ''}>{r[c].toFixed(DP[k])}</td>
                      ))}
                      <td style={{ color: good ? 'var(--clear-ink)' : 'var(--degraded-ink)' }}>{ch > 0 ? '+' : ''}{ch.toFixed(0)}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
}
