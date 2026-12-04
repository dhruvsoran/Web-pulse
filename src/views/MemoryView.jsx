import { useState } from 'react';
import { MapPin, Circle, Square, Copy, Check, Trash2, Download } from 'lucide-react';
import { usePulse } from '../live/PulseContext.jsx';
import { PageHead } from '../components/ui.jsx';

function readCells() {
  try {
    return JSON.parse(localStorage.getItem('webpulse-live:geo') || '{}');
  } catch {
    return {};
  }
}

export default function MemoryView() {
  const { pulse, pstate } = usePulse();
  const [trip, setTrip] = useState(null);
  const [geoStatus, setGeoStatus] = useState(null);
  const [oneTrip, setOneTrip] = useState(false);
  const [copied, setCopied] = useState(false);
  const [, refresh] = useState(0);
  const minTrips = oneTrip ? 1 : 2;
  const cells = Object.values(readCells()).sort((a, b) => (b.last || 0) - (a.last || 0));

  const enableGeo = () => {
    const ok = pulse?.enableGeolocation((e) => setGeoStatus(e.code === 1 ? 'Permission denied' : 'Unavailable'));
    setGeoStatus(ok ? 'Active' : 'Not supported');
  };
  const download = (t) => {
    try {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(t)], { type: 'application/json' }));
      a.download = `webpulse-trip-${t.startedAt.slice(0, 16).replace(/[:T]/g, '-')}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch {
      /* blocked in this context; copy is available */
    }
  };
  const stop = () => {
    const t = pulse.record(false);
    setTrip(t);
    if (t?.samples.length) download(t);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(trip));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard blocked */
    }
  };
  const fix = pstate?.fix;

  return (
    <div className="page">
      <PageHead title="Route Memory" sub="Dead spots learned from connectivity failures along real trips. Stored on this device only." />

      <div className="kpis">
        <div className="kpi">
          <div className="kpi__l">Location</div>
          <div className="kpi__v">{geoStatus ?? 'Off'}</div>
          <div className="kpi__s num">{fix ? `±${Math.round(fix.acc)} m` : 'No fix'}</div>
        </div>
        <div className="kpi">
          <div className="kpi__l">Failure cells</div>
          <div className="kpi__v num">{pstate?.geoCells ?? 0}</div>
          <div className="kpi__s">~130 m grid</div>
        </div>
        <div className="kpi">
          <div className="kpi__l">Confirmed dead spots</div>
          <div className="kpi__v num">{pstate?.geoZones ?? 0}</div>
          <div className="kpi__s">Seen on ≥ {minTrips} trip{minTrips > 1 ? 's' : ''}</div>
        </div>
        <div className="kpi">
          <div className="kpi__l">Recorder</div>
          <div className="kpi__v num">{pstate?.recording ? `${pstate.recorded} s` : trip ? `${trip.samples.length} s` : 'Idle'}</div>
          <div className="kpi__s">{pstate?.recording ? 'Recording' : trip ? 'Last trip' : '1 sample per second'}</div>
        </div>
      </div>

      <div className="card pad">
        <div className="card__head">
          <h3>Trip recorder</h3>
          <label className="switch small">
            <input type="checkbox" checked={oneTrip} onChange={(e) => { setOneTrip(e.target.checked); pulse?.setGeoMinTrips(e.target.checked ? 1 : 2); }} />
            Confirm after 1 trip
          </label>
        </div>
        <div className="btnrow">
          <button className="btn" onClick={enableGeo} disabled={!pulse || geoStatus === 'Active'}><MapPin /> Enable location</button>
          {!pstate?.recording ? (
            <button className="btn btn--primary" onClick={() => { pulse.record(true); setTrip(null); }} disabled={!pulse}><Circle /> Start recording</button>
          ) : (
            <button className="btn btn--primary" onClick={stop}><Square /> Stop recording</button>
          )}
          {trip && <button className="btn" onClick={() => download(trip)}><Download /> Download JSON</button>}
          {trip && <button className="btn" onClick={copy}>{copied ? <Check /> : <Copy />} Copy JSON</button>}
        </div>
        <p className="muted small" style={{ margin: '12px 0 0' }}>Recordings replay in Simulation under Import trips. The last file is replayed; earlier files train Route Memory.</p>
      </div>

      <div className="card pad">
        <div className="card__head">
          <h3>Learned cells</h3>
          <button className="btn btn--small" onClick={() => { pulse?.forgetPlaces(); refresh((n) => n + 1); }} disabled={!cells.length}><Trash2 /> Clear</button>
        </div>
        <div className="scroll">
          <table className="table num">
            <thead>
              <tr><th>Cell centre</th><th>Trips</th><th>Failures</th><th>Status</th><th>Last seen</th></tr>
            </thead>
            <tbody>
              {cells.slice(0, 50).map((c) => (
                <tr key={`${c.lat}-${c.lng}`}>
                  <td>{c.lat.toFixed(4)}, {c.lng.toFixed(4)}</td>
                  <td>{c.trips.length}</td>
                  <td>{c.hits}</td>
                  <td className={c.trips.length >= minTrips ? 'win' : ''}>{c.trips.length >= minTrips ? 'Confirmed' : 'Candidate'}</td>
                  <td>{c.last ? new Date(c.last).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' }) : '–'}</td>
                </tr>
              ))}
              {!cells.length && (
                <tr><td colSpan="5" className="muted">No cells yet. Cells are added when the connection fails while location is active.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
