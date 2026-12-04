import { useRef } from 'react';
import { Zap, Download, Send, SlidersHorizontal, Cpu, Database, ImageDown, Timer, Radio, MapPin, TrainFront, Users, Wifi } from 'lucide-react';
import model from '../engine/model.json';
import { usePulse, SOURCES } from '../live/PulseContext.jsx';
import LiveRider from '../live/LiveRider.jsx';
import { Spark, ModePill, PageHead } from '../components/ui.jsx';
import { kbps, mmss, MODE_META } from '../lib/format.js';

const SOURCE_ICON = { real: Wifi, fade: Zap, metro: TrainFront, stadium: Users };

const POLICIES = [
  { Icon: Radio, text: 'Live sync every 5 s, full-resolution media, server ETA', modes: ['normal'] },
  { Icon: Download, text: 'Prefetch upcoming orders and low-res maps', modes: ['prepare'] },
  { Icon: Send, text: 'Flush the outbox while the link holds', modes: ['prepare'] },
  { Icon: ImageDown, text: 'Lean payloads, low-res media, on-device photo compression and gzip', modes: ['prepare', 'degraded'] },
  { Icon: Cpu, text: 'ETA computed on device', modes: ['prepare', 'degraded', 'offline'] },
  { Icon: Timer, text: 'Location batched every 15 s, analytics deferred', modes: ['prepare', 'degraded'] },
  { Icon: SlidersHorizontal, text: 'Critical uploads only, concurrency 2', modes: ['degraded'] },
  { Icon: Database, text: 'Cache-only reads, writes held in the outbox', modes: ['offline'] },
];

const ROWS = [
  ['Deliveries', (m) => m.deliveries, 'higher'],
  ['Blocking wait', (m) => `${(m.waitMs / 1000).toFixed(0)} s`, 'lower', (m) => m.waitMs],
  ['Error screens', (m) => m.errors, 'lower'],
  ['Background updates lost', (m) => m.lost, 'lower'],
  ['Cache hits', (m) => m.cacheHits, 'info'],
];

export default function LiveView() {
  const { backend, pulse, pstate, server, source, pickSource, replay, enabled, setEnabled, meter, metricSets, getTransport, bump } = usePulse();
  const metrics = useRef(null);
  metrics.current = metricSets.current[enabled ? 'on' : 'off'];
  const mode = pstate ? MODE_META[pstate.mode] : MODE_META.normal;
  const progress = replay?.progress();
  const on = metricSets.current.on;
  const off = metricSets.current.off;

  return (
    <div className="page">
      <PageHead title="Live app" sub="Rider client on the live network, backed by the WebPulse API.">
        <label className="switch">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          WebPulse {enabled ? 'enabled' : 'disabled'}
        </label>
      </PageHead>

      <div className="toolbar">
        <div className="seg" role="group" aria-label="Network source">
          {SOURCES.map((s) => {
            const Icon = SOURCE_ICON[s.id];
            return (
              <button key={s.id} aria-pressed={source === s.id} onClick={() => pickSource(s.id)} disabled={!backend}>
                <Icon /> {s.label}
              </button>
            );
          })}
        </div>
        {progress && !progress.ended && (
          <span className="toolbar__note num">
            Replay {mmss(progress.t)} / {mmss(progress.length)}
            {progress.sample ? `, ${progress.sample.offline ? 'no connectivity' : `${kbps(progress.sample.down)}, ${progress.sample.rtt} ms`}` : ''}
          </span>
        )}
      </div>

      <div className="live__grid">
        <div className="live__phone">
          {backend && pulse ? (
            <LiveRider pulse={pulse} pstate={pstate} enabled={enabled} getTransport={getTransport} metrics={metrics} onChange={bump} />
          ) : (
            <div className="phone phone--live"><div className="phone__screen"><div className="overlay"><div><div className="spinner" />Connecting</div></div></div></div>
          )}
          <table className="table num ab">
            <thead>
              <tr><th>Session</th><th>Enabled</th><th>Disabled</th></tr>
            </thead>
            <tbody>
              {ROWS.map(([label, fmt, better, raw]) => {
                const a = (raw || fmt)(on);
                const b = (raw || fmt)(off);
                const win = better === 'lower' ? a < b : better === 'higher' ? a > b : false;
                return (
                  <tr key={label}>
                    <td>{label}</td>
                    <td className={win ? 'win' : ''}>{fmt(on)}</td>
                    <td>{fmt(off)}</td>
                  </tr>
                );
              })}
              <tr><td>Traffic, all requests</td><td colSpan="2">{(meter.current.bytes / 1e6).toFixed(2)} MB</td></tr>
            </tbody>
          </table>
        </div>

        <div className="card pad">
          <div className="card__head">
            <h3>Connection</h3>
            <ModePill mode={pstate?.mode ?? 'normal'} label={pstate ? undefined : 'Starting'} />
          </div>
          <div className="gauges">
            <div className="gauge">
              <div className="gauge__v num">{pstate?.rtt ? Math.round(pstate.rtt) : '–'}<small>ms</small></div>
              <div className="gauge__l">Round-trip time</div>
            </div>
            <div className="gauge">
              <div className="gauge__v num">{pstate?.measuredKbps ? kbps(pstate.measuredKbps) : '–'}</div>
              <div className="gauge__l">Measured throughput</div>
            </div>
            <div className="gauge">
              <div className="gauge__v num" style={{ color: pstate && pstate.risk >= model.threshold ? 'var(--prepare-ink)' : undefined }}>
                {pstate ? Math.round(pstate.risk * 100) : '–'}<small>%</small>
              </div>
              <div className="gauge__l">{pstate?.calibrating ? `Calibrating ${pstate.probes}/10` : 'Degradation risk, 15 s'}</div>
            </div>
            <div className="gauge">
              <div className="gauge__v num">{pstate ? pstate.outbox : '–'}</div>
              <div className="gauge__l">Outbox</div>
            </div>
          </div>
          {pstate && <Spark history={pstate.history} />}
          {pstate?.look && (
            <p className="zone-note"><MapPin size={16} /> Known dead spot {pstate.look.ttz > 0 ? `in ${Math.round(pstate.look.ttz)} s` : 'at current position'}, seen on {pstate.look.zone.seen} trips</p>
          )}
          <h4 className="sub">Active policies</h4>
          <ul className="plan">
            {POLICIES.map(({ Icon, text, modes }) => {
              const active = enabled && modes.includes(pstate?.mode ?? 'normal');
              return (
                <li key={text} className={active ? 'on' : ''} style={active ? { '--c': mode.color } : undefined}>
                  <Icon /> {text}
                </li>
              );
            })}
          </ul>
        </div>

        <div className="card pad">
          <div className="card__head">
            <h3>Server receipts</h3>
            <span className="muted small">{server?.storage ?? ''}</span>
          </div>
          <div className="srv__totals num">
            <div><b>{server?.total ?? '–'}</b>Proofs</div>
            <div><b>{server?.sync?.location ?? '–'}</b>Locations</div>
            <div><b>{server?.sync?.analytics ?? '–'}</b>Events</div>
          </div>
          <ul className="srv__list">
            {(server?.items || []).slice(0, 8).map((d, i) => (
              <li key={`${d.receivedAt}-${i}`}>
                <div className="srv__row"><b>Order #{d.orderId}</b><span className="num">{(d.wireBytes / 1024).toFixed(0)} KB</span></div>
                <span className="muted num small">
                  {d.quality}
                  {d.compressed ? `, gzip from ${(d.rawBytes / 1024).toFixed(0)} KB` : ''}
                  {d.queuedMs > 1500 ? `, held ${Math.round(d.queuedMs / 1000)} s on device` : ''}
                </span>
              </li>
            ))}
            {server && !server.items?.length && <li className="muted small">No receipts yet.</li>}
          </ul>
        </div>
      </div>
    </div>
  );
}
