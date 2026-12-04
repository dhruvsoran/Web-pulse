import { useId } from 'react';
import { Footprints } from 'lucide-react';
import { useSize } from '../lib/format.js';

// Transit-map view of the trip: stops, dead zones remembered from past
// trips (magenta), what happened today (red on the travelled line) and
// the rider moving along it.
export default function RouteMap({ stops, zones, length, pos, look, history = [], height = 124, emptyText }) {
  const [ref, { width }] = useSize();
  const uid = useId().replace(/:/g, '');
  if (!stops.length) {
    return (
      <div className="route__still">
        <Footprints />
        <span>{emptyText || 'The rider is standing still in this scenario, so Route Memory has nothing to look ahead to. The signal-trend forecast does the work here.'}</span>
      </div>
    );
  }
  const W = Math.max(320, width);
  const padL = 16;
  const padR = 16;
  const x = (p) => padL + (Math.max(0, Math.min(length, p)) / length) * (W - padL - padR);
  const LY = 60;
  const narrow = W < 560;

  // today's line: blue where fine, red where the connection was degraded
  const segs = [];
  for (const h of history) {
    if (h.pos == null) continue;
    const last = segs[segs.length - 1];
    if (last && last.bad === h.degraded) last.to = h.pos + 1;
    else segs.push({ from: h.pos, to: h.pos + 1, bad: h.degraded });
  }

  let prevX = -999;
  let row = 0;
  const stopLabels = stops.map((s) => {
    const sx = x(s.pos);
    row = sx - prevX < (narrow ? 90 : 120) ? 1 - row : 0;
    prevX = sx;
    return { ...s, sx, y: row ? 16 : 36 };
  });

  return (
    <div className="route" ref={ref}>
      <svg height={height} role="img" aria-label="Route with remembered dead zones and the rider's position">
        <defs>
          <pattern id={`h${uid}`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="6" style={{ stroke: 'var(--memory)' }} strokeWidth="2" opacity="0.35" />
          </pattern>
        </defs>

        {/* full route, not yet travelled */}
        <line x1={x(0)} x2={x(length)} y1={LY} y2={LY} style={{ stroke: 'var(--route-soft)' }} strokeWidth="10" strokeLinecap="round" />

        {/* remembered dead zones */}
        {zones.map((z, i) => (
          <g key={i}>
            <rect x={x(z.start) - 4} y={LY - 15} width={Math.max(12, x(z.end) - x(z.start) + 8)} height={30} rx={15} fill={`url(#h${uid})`} style={{ stroke: 'var(--memory)' }} strokeWidth="2" />
            {!narrow && (
              <text className="route__zone" x={x(z.start) - 2} y={LY + 36}>
                Dead zone, {z.seen} of {z.of} trips{z.sudden ? ', no warning' : ''}
              </text>
            )}
          </g>
        ))}

        {/* travelled today */}
        {segs.map((s, i) => (
          <line key={i} x1={x(s.from)} x2={x(s.to)} y1={LY} y2={LY} style={{ stroke: s.bad ? 'var(--degraded)' : 'var(--route)' }} strokeWidth="10" strokeLinecap={i === 0 ? 'round' : 'butt'} />
        ))}

        {/* stops */}
        {stopLabels.map((s) => (
          <g key={s.name}>
            <line x1={s.sx} x2={s.sx} y1={s.y + 5} y2={LY - 9} style={{ stroke: 'var(--line-strong)' }} strokeWidth="1" />
            <circle cx={s.sx} cy={LY} r="8" style={{ fill: 'var(--surface)', stroke: 'var(--ink)' }} strokeWidth="3" />
            <text className="route__stop" x={s.sx} y={s.y} textAnchor={s.sx < 60 ? 'start' : s.sx > W - 60 ? 'end' : 'middle'}>{s.name}</text>
          </g>
        ))}

        {/* look-ahead callout */}
        {look && look.risk > 0 && look.ttz > 0.5 && (
          <g>
            <line x1={x(pos)} x2={x(look.zone.start)} y1={LY + 22} y2={LY + 22} style={{ stroke: 'var(--memory)' }} strokeWidth="2" strokeDasharray="5 4" />
            <text className="route__callout" x={x(pos)} y={LY + 58} textAnchor={x(pos) > W - 220 ? 'end' : 'start'}>
              Known dead zone in {Math.round(look.ttz)} s
            </text>
          </g>
        )}

        {/* rider */}
        {pos != null && (
          <g transform={`translate(${x(pos)},${LY})`}>
            <circle r="9" className="rider-ring" style={{ fill: 'var(--route)' }} opacity="0.5" />
            <circle r="9" style={{ fill: 'var(--bg)', stroke: 'var(--ink)' }} strokeWidth="4" />
            <circle r="3.5" style={{ fill: 'var(--ink)' }} />
          </g>
        )}
      </svg>
    </div>
  );
}
