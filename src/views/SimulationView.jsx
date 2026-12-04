import { useCallback, useEffect, useRef, useState } from 'react';
import { Play, Pause, RotateCcw, FastForward, TrainFront, Building2, Car, Users, FileUp, Route } from 'lucide-react';
import { parseTrip, tripsToScenario } from '../engine/realtrip.js';
import model from '../engine/model.json';
import { SCENARIOS } from '../engine/traces.js';
import { createSim } from '../engine/sim.js';
import ForecastChart from '../components/ForecastChart.jsx';
import RouteMap from '../components/RouteMap.jsx';
import Phone from '../components/Phone.jsx';
import DecisionLog from '../components/DecisionLog.jsx';
import Results from '../components/Results.jsx';
import { PageHead } from '../components/ui.jsx';
import { mmss } from '../lib/format.js';

const SPEEDS = [1, 4, 10];
const ICONS = { metro: TrainFront, handoff: Building2, highway: Car, stadium: Users, custom: Route };

function Stats({ client, tone }) {
  const m = client.metrics;
  const waiting = m.waitTotal + (client.ui.waiting ? (client.now ?? 0) - client.ui.waitingSince : 0);
  return (
    <div className="stats num">
      <div className={tone === 'pulse' ? 'good' : ''}><b>{m.deliveries}</b>Deliveries</div>
      <div className={tone === 'standard' && waiting > 20 ? 'bad' : ''}><b>{waiting.toFixed(0)} s</b>Waiting</div>
      <div className={m.errors ? 'bad' : ''}><b>{m.errors}</b>Errors</div>
      <div><b>{(client.link.bytes / 1e6).toFixed(1)}</b>MB</div>
    </div>
  );
}

export default function SimulationView() {
  const [scenarioId, setScenarioId] = useState(SCENARIOS[0].id);
  const [memoryOn, setMemoryOn] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(4);
  const [report, setReport] = useState(null);
  const [, setFrame] = useState(0);
  const [custom, setCustom] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const fileRef = useRef(null);
  const simRef = useRef(null);
  const resultsRef = useRef(null);
  const all = custom ? [...SCENARIOS, custom] : SCENARIOS;
  const scenario = all.find((s) => s.id === scenarioId) || SCENARIOS[0];
  const canRemember = !!scenario.route;

  const reset = useCallback(() => {
    simRef.current = createSim({ scenario, model, seed: 1, memory: memoryOn });
    setReport(null);
    setFrame((f) => f + 1);
  }, [scenario, memoryOn]);

  useEffect(() => {
    reset();
    setPlaying(false);
  }, [reset]);

  const finish = useCallback(() => {
    setPlaying(false);
    setReport(simRef.current.report());
    setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
  }, []);

  useEffect(() => {
    if (!playing) return;
    let raf;
    let last = performance.now();
    let lastPaint = 0;
    const loop = (now) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const sim = simRef.current;
      sim.advance(dt * speed);
      if (now - lastPaint > 45) {
        lastPaint = now;
        setFrame((f) => f + 1);
      }
      if (sim.done) {
        setFrame((f) => f + 1);
        finish();
        return;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, finish]);

  async function loadTrips(e) {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    try {
      const trips = (await Promise.all(files.map(async (f) => parseTrip(await f.text())))).sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt)));
      setCustom(tripsToScenario(trips));
      setLoadError(null);
      setScenarioId('custom');
    } catch (err) {
      setLoadError(err.message || 'Could not read that file.');
    }
  }

  const sim = simRef.current;
  if (!sim) return null;
  const t = sim.t;
  const togglePlay = () => {
    if (sim.done) {
      reset();
      setPlaying(true);
    } else setPlaying((p) => !p);
  };

  return (
    <div className="page">
      <PageHead title="Simulation" sub="Standard client and WebPulse client on an identical simulated network, same user actions.">
        <button className="btn" onClick={() => fileRef.current?.click()}><FileUp /> Import trips</button>
        <input ref={fileRef} type="file" accept=".json,application/json" multiple hidden onChange={loadTrips} />
      </PageHead>

      <div className="toolbar">
        <div className="seg" role="group" aria-label="Network profile">
          {all.map((s) => {
            const Icon = ICONS[s.id];
            return (
              <button key={s.id} aria-pressed={s.id === scenarioId} onClick={() => setScenarioId(s.id)}>
                <Icon /> {s.short}
              </button>
            );
          })}
        </div>
        <div className="toolbar__right">
          <label className="switch" title={canRemember ? '' : 'No route in this profile'}>
            <input type="checkbox" checked={memoryOn && canRemember} disabled={!canRemember} onChange={(e) => setMemoryOn(e.target.checked)} />
            Route Memory
          </label>
          <div className="speed" role="group" aria-label="Playback speed">
            {SPEEDS.map((s) => (
              <button key={s} aria-pressed={s === speed} onClick={() => setSpeed(s)}>{s}×</button>
            ))}
          </div>
          <button className="btn btn--primary" onClick={togglePlay}>
            {playing ? <Pause /> : <Play />} {playing ? 'Pause' : sim.done ? 'Run again' : t > 0 ? 'Resume' : 'Run'}
          </button>
          <button className="btn btn--icon" onClick={() => { setPlaying(false); reset(); }} aria-label="Reset" title="Reset"><RotateCcw /></button>
          <button className="btn" onClick={() => { setPlaying(false); sim.runToEnd(); setFrame((f) => f + 1); finish(); }}><FastForward /> Results</button>
        </div>
      </div>

      <div className="scen-blurb">
        <p>{loadError ? <span style={{ color: 'var(--degraded-ink)' }}>{loadError}</span> : scenario.blurb}</p>
        <span className="clock num"><b>{mmss(t)}</b> / {mmss(sim.duration)}</span>
      </div>

      <div className="card lab__map">
        <div className="card__head">
          <h3>
            {scenario.custom
              ? scenario.route ? `Recorded route, ${scenario.custom.past.length} training trip${scenario.custom.past.length === 1 ? '' : 's'}` : 'Recorded trip, no location data'
              : scenario.route ? `${scenario.route.kind}, dead zones from 3 previous trips` : 'Stationary user'}
          </h3>
          <div className="legend">
            <span><i className="swatch" style={{ background: 'var(--route)' }} /> Travelled</span>
            <span><i className="swatch" style={{ background: 'var(--degraded)' }} /> No signal</span>
            <span><i className="swatch swatch--box" style={{ background: 'var(--memory)', opacity: 0.6 }} /> Remembered dead zone</span>
          </div>
        </div>
        <RouteMap
          stops={sim.stops}
          zones={sim.memoryOn ? sim.zones : []}
          length={sim.routeLength}
          pos={sim.history.length ? sim.history[sim.history.length - 1].pos : 0}
          look={sim.pulse.look}
          history={sim.history}
          emptyText={scenario.custom ? 'No location data in this recording. Route Memory is unavailable.' : 'Stationary profile. Route Memory is not applicable; the signal-trend model handles prediction.'}
        />
      </div>

      <div className="arena">
        <div className="device">
          <div className="device__label"><i className="dot" style={{ background: 'var(--offline)' }} /> Standard client</div>
          <Phone client={sim.standard} t={t} />
          <Stats client={sim.standard} tone="standard" />
        </div>
        <div className="device">
          <div className="device__label"><i className="dot" style={{ background: 'var(--route)' }} /> WebPulse client</div>
          <Phone client={sim.pulse} t={t} />
          <Stats client={sim.pulse} tone="pulse" />
        </div>
        <DecisionLog pulse={sim.pulse} threshold={model.threshold} memoryOn={sim.memoryOn} />
      </div>

      <ForecastChart history={sim.history} duration={sim.duration} threshold={model.threshold} memory={sim.memoryOn} />

      <div ref={resultsRef} style={{ scrollMarginTop: 80 }}>{report && <Results report={report} />}</div>
    </div>
  );
}
