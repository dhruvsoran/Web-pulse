import { useId } from 'react';
import { useSize, mmss, MODE_META } from '../lib/format.js';

const LOG_MIN = Math.log(60);
const LOG_MAX = Math.log(40000);

function runs(history, key) {
  const out = [];
  let cur = null;
  for (const h of history) {
    const v = h[key];
    if (!cur || cur.v !== v) {
      cur = { v, from: h.t, to: h.t + 1 };
      out.push(cur);
    } else cur.to = h.t + 1;
  }
  return out;
}

export default function ForecastChart({ history, duration, threshold, height = 260, memory = true }) {
  const [ref, { width }] = useSize();
  const uid = useId().replace(/:/g, '');
  const W = Math.max(320, width);
  const H = height;
  const padL = 64;
  const padR = 12;
  const plotW = W - padL - padR;
  const bwTop = 24;
  const bwBot = Math.round(H * 0.5);
  const rkTop = Math.round(H * 0.6);
  const rkBot = H - 50;
  const x = (t) => padL + (t / duration) * plotW;
  const yBw = (k) => bwBot - ((Math.log(Math.max(60, k)) - LOG_MIN) / (LOG_MAX - LOG_MIN)) * (bwBot - bwTop);
  const yRk = (r) => rkBot - r * (rkBot - rkTop);
  const last = history[history.length - 1];
  const now = last ? last.t + 1 : 0;

  let truthArea = '';
  let obsLine = '';
  const line = (key) => history.map((h, i) => `${i ? 'L' : 'M'}${x(h.t + 0.5).toFixed(1)},${yRk(Math.min(1, h[key] ?? 0)).toFixed(1)}`).join(' ');
  if (history.length) {
    truthArea = `M${x(history[0].t)},${bwBot} ` + history.map((h) => `L${x(h.t)},${h.offline ? bwBot : yBw(h.down)} L${x(h.t + 1)},${h.offline ? bwBot : yBw(h.down)}`).join(' ') + ` L${x(now)},${bwBot} Z`;
    let pen = false;
    for (const h of history) {
      if (h.obsDown == null || h.mode === 'offline') {
        pen = false;
        continue;
      }
      obsLine += `${pen ? 'L' : 'M'}${x(h.t + 0.5).toFixed(1)},${yBw(h.obsDown).toFixed(1)} `;
      pen = true;
    }
  }
  const trendLine = history.length ? line('riskTrend') : '';
  const memArea = history.length ? `${line('riskMemory')} L${x(last.t + 0.5)},${rkBot} L${x(history[0].t + 0.5)},${rkBot} Z` : '';
  const modeRuns = runs(history, 'mode');
  const degRuns = runs(history, 'degraded').filter((r) => r.v);
  const step = W < 640 ? 60 : 30;
  const ticks = [];
  for (let s = 0; s <= duration; s += step) ticks.push(s);
  const preparing = last && last.mode === 'prepare';
  const etaOk = preparing && last.eta && last.eta <= 15;
  const eta = preparing ? Math.min(etaOk ? last.eta : 15, duration - now) : null;

  return (
    <div className="card chart">
      <div className="chart__head">
        <h3>Network and forecast</h3>
        <div className="legend">
          <span><i className="swatch swatch--box" style={{ background: 'var(--line-strong)' }} /> Actual bandwidth</span>
          <span><i className="swatch" style={{ background: 'var(--clear)' }} /> Measured</span>
          <span><i className="swatch" style={{ background: 'var(--trend)' }} /> Trend risk</span>
          {memory && <span><i className="swatch swatch--box" style={{ background: 'var(--memory)', opacity: 0.5 }} /> Memory risk</span>}
          <span><i className="swatch swatch--box" style={{ background: 'var(--degraded)' }} /> Degraded</span>
        </div>
      </div>
      <div ref={ref}>
        <svg height={H} role="img" aria-label="Bandwidth over time with WebPulse's forecast risk">
          <defs>
            <linearGradient id={`ta${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" style={{ stopColor: 'var(--offline)', stopOpacity: 0.35 }} />
              <stop offset="1" style={{ stopColor: 'var(--offline)', stopOpacity: 0.05 }} />
            </linearGradient>
            <linearGradient id={`fz${uid}`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" style={{ stopColor: 'var(--prepare)', stopOpacity: 0.35 }} />
              <stop offset="1" style={{ stopColor: 'var(--prepare)', stopOpacity: 0 }} />
            </linearGradient>
          </defs>

          <text x={padL - 10} y={13} textAnchor="end">mode</text>
          {modeRuns.map((r, i) => (
            <rect key={i} x={x(r.from)} y={4} width={Math.max(1, x(r.to) - x(r.from))} height={10} rx={3} fill={MODE_META[r.v]?.color} opacity={r.v === 'normal' ? 0.35 : 1} />
          ))}

          {[100, 1000, 10000].map((k) => (
            <g key={k}>
              <line x1={padL} x2={W - padR} y1={yBw(k)} y2={yBw(k)} style={{ stroke: 'var(--line)' }} />
              <text x={padL - 10} y={yBw(k) + 4} textAnchor="end">{k >= 1000 ? `${k / 1000} Mbps` : `${k} kbps`}</text>
            </g>
          ))}
          <path d={truthArea} fill={`url(#ta${uid})`} />
          <path d={obsLine} fill="none" style={{ stroke: 'var(--clear)' }} strokeWidth="2.2" strokeLinejoin="round" />
          {preparing && (
            <g>
              <rect x={x(now)} y={bwTop} width={Math.max(0, x(now + eta) - x(now))} height={bwBot - bwTop} fill={`url(#fz${uid})`} />
              <text className="eta-flag" x={Math.min(x(now) + 8, W - 190)} y={bwTop + 16}>
                {etaOk ? `Trouble in about ${Math.max(1, Math.round(last.eta))} s` : 'Trouble likely within 15 s'}
              </text>
            </g>
          )}

          <text x={padL - 10} y={yRk(1) + 4} textAnchor="end">risk 100%</text>
          <text x={padL - 10} y={yRk(0) + 4} textAnchor="end">0</text>
          <line x1={padL} x2={W - padR} y1={yRk(0)} y2={yRk(0)} style={{ stroke: 'var(--line)' }} />
          <line x1={padL} x2={W - padR} y1={yRk(threshold)} y2={yRk(threshold)} style={{ stroke: 'var(--prepare)' }} strokeDasharray="4 4" />
          <text x={W - padR} y={yRk(threshold) - 5} textAnchor="end" style={{ fill: 'var(--prepare-ink)' }}>prepares above {Math.round(threshold * 100)}%</text>
          {memory && <path d={memArea} style={{ fill: 'var(--memory)' }} opacity="0.28" />}
          <path d={trendLine} fill="none" style={{ stroke: 'var(--trend)' }} strokeWidth="2.2" />

          <text x={padL - 10} y={H - 27} textAnchor="end">actual</text>
          <rect x={padL} y={H - 35} width={plotW} height={9} rx={3} style={{ fill: 'var(--panel)' }} />
          {degRuns.map((r, i) => (
            <rect key={i} x={x(r.from)} y={H - 35} width={Math.max(1, x(Math.min(r.to, now)) - x(r.from))} height={9} rx={2} style={{ fill: 'var(--degraded)' }} />
          ))}
          {ticks.map((s) => (
            <text key={s} x={x(s)} y={H - 8} textAnchor="middle">{mmss(s)}</text>
          ))}
          {last && now < duration && <line x1={x(now)} x2={x(now)} y1={2} y2={H - 24} style={{ stroke: 'var(--ink)' }} strokeOpacity="0.6" />}
        </svg>
      </div>
    </div>
  );
}
