import { ArrowUpRight } from 'lucide-react';
import model from '../engine/model.json';
import benchmark from '../engine/benchmark.json';
import { SCENARIOS } from '../engine/traces.js';
import { usePulse } from '../live/PulseContext.jsx';
import { Spark, ModePill, PageHead } from '../components/ui.jsx';
import { kbps } from '../lib/format.js';

const { rows, forecast } = benchmark;
const avgChange = (k) => {
  const r = rows.filter((x) => x.k === k);
  return r.reduce((a, x) => a + (x.pulse - x.standard) / Math.max(1e-6, x.standard), 0) / r.length;
};
const pct = (v) => `${v > 0 ? '+' : '−'}${Math.abs(Math.round(v * 100))}%`;

function Open({ to, children }) {
  return (
    <a className="link" href={`#${to}`}>
      {children} <ArrowUpRight size={14} />
    </a>
  );
}

export default function OverviewView() {
  const { backend, pstate, server } = usePulse();
  const m = model.metrics;
  const errs = rows.filter((r) => r.k === 'errors');
  const maxWait = Math.max(...rows.filter((r) => r.k === 'waitTotal').map((r) => r.standard));
  const fullCaught = forecast.reduce((a, f) => a + f.fullCaught, 0);
  const trendCaught = forecast.reduce((a, f) => a + f.trendCaught, 0);
  const events = forecast.reduce((a, f) => a + f.events, 0);

  return (
    <div className="page">
      <PageHead title="Overview" sub="Predictive network-aware delivery app: forecast, Route Memory and adaptive client behaviour." />

      <div className="kpis">
        <div className="kpi"><div className="kpi__l">Blocking wait</div><div className="kpi__v num good">{pct(avgChange('waitTotal'))}</div><div className="kpi__s">vs standard client, 4 profiles</div></div>
        <div className="kpi"><div className="kpi__l">Deliveries per trip</div><div className="kpi__v num good">{pct(avgChange('deliveries'))}</div><div className="kpi__s">Same time and network</div></div>
        <div className="kpi"><div className="kpi__l">Error screens</div><div className="kpi__v num">{errs.reduce((a, r) => a + r.pulse, 0).toFixed(0)}</div><div className="kpi__s">Standard: {errs.reduce((a, r) => a + r.standard, 0).toFixed(1)} per 4 trips</div></div>
        <div className="kpi"><div className="kpi__l">Data transferred</div><div className="kpi__v num good">{pct(avgChange('dataMB'))}</div><div className="kpi__s">Lean payloads, low-res media</div></div>
      </div>

      <div className="grid2">
        <div className="card pad">
          <div className="card__head">
            <h3>Live connection</h3>
            <ModePill mode={pstate?.mode ?? 'normal'} label={pstate ? undefined : 'Starting'} />
          </div>
          <div className="minis num">
            <div><b>{pstate?.rtt ? `${Math.round(pstate.rtt)} ms` : '–'}</b>RTT</div>
            <div><b>{pstate?.measuredKbps ? kbps(pstate.measuredKbps) : '–'}</b>Throughput</div>
            <div><b>{pstate ? `${Math.round(pstate.risk * 100)}%` : '–'}</b>Risk, 15 s</div>
            <div><b>{pstate ? pstate.outbox : '–'}</b>Outbox</div>
          </div>
          {pstate && <Spark history={pstate.history} height={88} />}
          <Open to="live">Live app</Open>
        </div>
        <div className="card pad">
          <div className="card__head">
            <h3>Backend</h3>
            <span className="pill"><i style={{ background: backend ? (backend.real ? 'var(--clear)' : 'var(--prepare)') : 'var(--offline)' }} /> {backend ? (backend.real ? 'Connected' : 'Local emulation') : 'Connecting'}</span>
          </div>
          <div className="minis num">
            <div><b>{server?.total ?? '–'}</b>Proofs received</div>
            <div><b>{server?.sync?.location ?? '–'}</b>Locations</div>
            <div><b>{server?.sync?.analytics ?? '–'}</b>Events</div>
            <div><b>{server?.storage ? server.storage.replace(' demo server', '') : '–'}</b>Storage</div>
          </div>
          <table className="table small num" style={{ marginTop: 8 }}>
            <tbody>
              {(server?.items || []).slice(0, 4).map((d, i) => (
                <tr key={i}><td>Order #{d.orderId}</td><td>{(d.wireBytes / 1024).toFixed(0)} KB{d.compressed ? ', gzip' : ''}</td><td>{d.queuedMs > 1500 ? `held ${Math.round(d.queuedMs / 1000)} s` : 'direct'}</td></tr>
              ))}
              {server && !server.items?.length && <tr><td className="muted" colSpan="3">No receipts yet</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid3">
        <div className="card pad">
          <h3>Forecast</h3>
          <div className="minis minis--2 num">
            <div><b>{Math.round(m.eventsCaught * 100)}%</b>Anticipated, held-out</div>
            <div><b>{m.medianLeadSeconds.toFixed(0)} s</b>Median lead</div>
            <div><b>{Math.round(m.alarmPrecision * 100)}%</b>Alert precision</div>
            <div><b>{m.auc.toFixed(2)}</b>ROC AUC</div>
          </div>
          <Open to="model">Model</Open>
        </div>
        <div className="card pad">
          <h3>Route Memory</h3>
          <div className="minis minis--2 num">
            <div><b>{Math.round((100 * fullCaught) / events)}%</b>Anticipated with memory</div>
            <div><b>{Math.round((100 * trendCaught) / events)}%</b>Trend only</div>
            <div><b>{pstate?.geoCells ?? 0}</b>Failure cells, this device</div>
            <div><b>{pstate?.geoZones ?? 0}</b>Confirmed dead spots</div>
          </div>
          <Open to="memory">Route Memory</Open>
        </div>
        <div className="card pad">
          <h3>Blocking wait by profile</h3>
          <div className="wbars">
            {SCENARIOS.map((sc) => {
              const r = rows.find((x) => x.scenario === sc.id && x.k === 'waitTotal');
              return (
                <div className="bars__row" key={sc.id}>
                  <span>{sc.short}</span>
                  <div className="bars__pair">
                    <div className="bar bar--std" style={{ width: `${(r.standard / maxWait) * 100}%` }} title={`Standard ${r.standard.toFixed(0)} s`} />
                    <div className="bar bar--pulse" style={{ width: `${(r.pulse / maxWait) * 100}%` }} title={`WebPulse ${r.pulse.toFixed(0)} s`} />
                  </div>
                  <span className="num muted small">{r.standard.toFixed(0)} → {r.pulse.toFixed(0)} s</span>
                </div>
              );
            })}
          </div>
          <Open to="benchmark">Benchmark</Open>
        </div>
      </div>
    </div>
  );
}
