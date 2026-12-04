import { Activity, Brain, MapPinned, Zap, RotateCw } from 'lucide-react';
import model from '../engine/model.json';
import { PageHead } from '../components/ui.jsx';

const NAMES = {
  rttSlope: ['Latency trend, 8 s', 'Slope of log RTT over the last 8 successful probes'],
  rttSlopeShort: ['Latency trend, 4 s', 'Slope of log RTT over the last 4 successful probes'],
  rttRise: ['Latency vs baseline', 'Smoothed log RTT minus its level 12 to 25 s earlier'],
  downSlope: ['Throughput trend', 'Slope of log throughput over recent measurements'],
  downDrop: ['Throughput vs baseline', 'Smoothed log throughput minus its level 12 to 25 s earlier'],
  downDip: ['Throughput dips', 'Recent minimum relative to the smoothed level'],
  failRate: ['Probe failures, 10 s', 'Share of failed probes in the last 10 seconds'],
};

const PIPELINE = [
  { Icon: Activity, title: 'Sense', text: '300-byte probe every second; download speed test every 12 s; Network Information API; online and offline events.' },
  { Icon: Brain, title: 'Forecast', text: 'Seven change features over a 25 s window. Logistic model, 15 s horizon, calibrated output.' },
  { Icon: MapPinned, title: 'Remember', text: 'Failure cells of about 130 m per trip. Cells seen on two trips become dead spots; look-ahead along heading.' },
  { Icon: Zap, title: 'Act', text: 'Prepare mode above the threshold: prefetch, outbox flush, lean payloads, low-res media, on-device ETA, batched sync.' },
  { Icon: RotateCw, title: 'Recover', text: 'Cache-first reads and a durable priority outbox while degraded; drain with exponential backoff on recovery.' },
];

export default function ModelView() {
  const m = model.metrics;
  const weights = model.features.map((f, i) => ({ f, w: model.coef[i] })).sort((a, b) => Math.abs(b.w) - Math.abs(a.w));
  const maxW = Math.max(...weights.map((x) => Math.abs(x.w)));
  return (
    <div className="page">
      <PageHead title="Model" sub={`${model.name}, logistic regression, ${model.horizonSeconds} s horizon. Trained on ${m.trainTraces} traces, evaluated on ${m.testTraces} held-out traces.`} />

      <div className="kpis">
        <div className="kpi"><div className="kpi__l">Degradations anticipated</div><div className="kpi__v num">{Math.round(m.eventsCaught * 100)}%</div><div className="kpi__s">Lead ≥ 2 s</div></div>
        <div className="kpi"><div className="kpi__l">Median lead time</div><div className="kpi__v num">{m.medianLeadSeconds.toFixed(0)} s</div><div className="kpi__s">Mean {m.meanLeadSeconds} s</div></div>
        <div className="kpi"><div className="kpi__l">Alert precision</div><div className="kpi__v num">{Math.round(m.alarmPrecision * 100)}%</div><div className="kpi__s">{m.falseAlarmsPerHour.toFixed(0)} false alerts per hour</div></div>
        <div className="kpi"><div className="kpi__l">ROC AUC</div><div className="kpi__v num">{m.auc.toFixed(2)}</div><div className="kpi__s">GBM reference {m.gbReferenceAuc.toFixed(2)}</div></div>
      </div>

      <div className="card pad">
        <h3>Pipeline</h3>
        <div className="pipeline">
          {PIPELINE.map(({ Icon, title, text }) => (
            <div className="pipe" key={title}>
              <Icon />
              <b>{title}</b>
              <p>{text}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="grid2">
        <div className="card pad">
          <h3>Feature weights</h3>
          <p className="muted small">Standardised coefficients. Positive values raise risk.</p>
          <div className="weights">
            {weights.map(({ f, w }) => (
              <div className="weight" key={f} title={NAMES[f]?.[1]}>
                <span>{NAMES[f]?.[0] || f}</span>
                <div className="weight__track">
                  <div className="weight__fill" style={{ left: w >= 0 ? '50%' : `${50 - (Math.abs(w) / maxW) * 50}%`, width: `${(Math.abs(w) / maxW) * 50}%`, background: w >= 0 ? 'var(--prepare)' : 'var(--trend)' }} />
                  <div className="weight__mid" />
                </div>
                <span className="weight__v num">{w > 0 ? '+' : ''}{w.toFixed(2)}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="card pad">
          <h3>Configuration</h3>
          <table className="table num">
            <tbody>
              <tr><td>Action threshold</td><td>{Math.round(model.threshold * 100)}%</td></tr>
              <tr><td>Threshold rule</td><td>Lowest value with ≥ 70% alert precision on training traces</td></tr>
              <tr><td>Degraded definition</td><td>Offline, &lt; 300 kbps, or RTT &gt; 900 ms</td></tr>
              <tr><td>Prepare hold</td><td>8 s after last alert</td></tr>
              <tr><td>Warm-up</td><td>10 probes</td></tr>
              <tr><td>Combination</td><td>1 − (1 − trend)(1 − memory)</td></tr>
              <tr><td>Training rows</td><td>{m.trainRows.toLocaleString('en-IN')}</td></tr>
              <tr><td>Test rows</td><td>{m.testRows.toLocaleString('en-IN')}</td></tr>
              <tr><td>Inference cost</td><td>{model.features.length} multiply-adds and a sigmoid</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
