import model from '../engine/model.json';
import { MODE_META, useSize } from '../lib/format.js';

export function Spark({ history, height = 96 }) {
  const [ref, { width }] = useSize();
  const W = Math.max(200, width);
  const H = height;
  const n = 90;
  const x = (i) => (i / (n - 1)) * W;
  const off = n - history.length;
  const yR = (v) => H - 6 - ((Math.log(Math.max(10, v)) - Math.log(10)) / (Math.log(3000) - Math.log(10))) * (H - 16);
  const yK = (r) => H - 6 - r * (H - 16);
  let rtt = '';
  let pen = false;
  history.forEach((h, i) => {
    if (h.rtt == null) return (pen = false);
    rtt += `${pen ? 'L' : 'M'}${x(i + off).toFixed(1)},${yR(h.rtt).toFixed(1)} `;
    pen = true;
  });
  const risk = history.map((h, i) => `${i ? 'L' : 'M'}${x(i + off).toFixed(1)},${yK(h.risk).toFixed(1)}`).join(' ');
  return (
    <div ref={ref} className="spark">
      <svg width="100%" height={H} aria-label="Round-trip time and forecast risk, last 90 seconds">
        {history.map((h, i) => (h.mode !== 'normal' ? <rect key={i} x={x(i + off) - W / n / 2} y={0} width={W / n + 0.5} height={H - 6} fill={MODE_META[h.mode].color} opacity="0.16" /> : null))}
        <line x1="0" x2={W} y1={yK(model.threshold)} y2={yK(model.threshold)} style={{ stroke: 'var(--prepare)' }} strokeDasharray="4 4" />
        <path d={rtt} fill="none" style={{ stroke: 'var(--clear)' }} strokeWidth="2" />
        <path d={risk} fill="none" style={{ stroke: 'var(--trend)' }} strokeWidth="2" />
      </svg>
      <div className="legend">
        <span><i className="swatch" style={{ background: 'var(--clear)' }} /> RTT</span>
        <span><i className="swatch" style={{ background: 'var(--trend)' }} /> Risk</span>
        <span>90 s window</span>
      </div>
    </div>
  );
}

export function ModePill({ mode, label }) {
  const m = MODE_META[mode] || MODE_META.normal;
  return (
    <span className="pill" style={{ color: m.ink }}>
      <i style={{ background: m.color }} /> {label || m.label}
    </span>
  );
}

export function PageHead({ title, sub, children }) {
  return (
    <div className="page__head">
      <div>
        <h1 className="page__title">{title}</h1>
        {sub && <p className="page__sub">{sub}</p>}
      </div>
      {children && <div className="page__actions">{children}</div>}
    </div>
  );
}
