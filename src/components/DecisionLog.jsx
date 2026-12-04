import { AnimatePresence, motion } from 'framer-motion';
import { Radar, Download, Send, SlidersHorizontal, Gauge, CloudOff, Wifi, CheckCheck, Cpu, Sun, MapPinned } from 'lucide-react';
import { mmss, MODE_META } from '../lib/format.js';

const KIND = {
  memory: { Icon: MapPinned, c: 'var(--memory)' },
  forecast: { Icon: Radar, c: 'var(--trend)' },
  prefetch: { Icon: Download, c: 'var(--route)' },
  sync: { Icon: Send, c: 'var(--clear)' },
  adapt: { Icon: SlidersHorizontal, c: 'var(--route)' },
  degraded: { Icon: Gauge, c: 'var(--degraded)' },
  offline: { Icon: CloudOff, c: 'var(--offline)' },
  recover: { Icon: Wifi, c: 'var(--clear)' },
  synced: { Icon: CheckCheck, c: 'var(--clear)' },
  compute: { Icon: Cpu, c: 'var(--route)' },
  normal: { Icon: Sun, c: 'var(--clear)' },
};

export default function DecisionLog({ pulse, threshold, memoryOn }) {
  const items = pulse.log.slice(-40).reverse();
  const mode = MODE_META[pulse.mode];
  const risk = pulse.risk ?? 0;
  const down = pulse.mode === 'offline' || pulse.mode === 'degraded';
  return (
    <div className="card log">
      <div className="log__head">
        <h3 style={{ margin: 0 }}>Decision log</h3>
        <span className="pill" style={{ color: mode.ink }}>
          <i style={{ background: mode.color }} /> {mode.label}
        </span>
      </div>
      <div className="risk">
        <div className="risk__row">
          <span className="risk__label">{down ? 'Link degraded or offline' : 'Degradation risk, next 15 s'}</span>
          <span className="risk__value num" style={{ color: risk >= threshold ? 'var(--prepare-ink)' : 'var(--ink)' }}>{Math.round(risk * 100)}%</span>
        </div>
        {!down && (
          <div className="risk__bars">
            <span>Signal trend</span>
            <div className="risk__track">
              <div className="risk__fill" style={{ width: `${(pulse.riskTrend ?? 0) * 100}%`, background: 'var(--trend)' }} />
              <div className="risk__thr" style={{ left: `${threshold * 100}%` }} />
            </div>
            <span>Route Memory</span>
            <div className="risk__track" title={memoryOn ? '' : 'Off in this run'}>
              <div className="risk__fill" style={{ width: `${(pulse.riskMemory ?? 0) * 100}%`, background: 'var(--memory)' }} />
              <div className="risk__thr" style={{ left: `${threshold * 100}%` }} />
            </div>
          </div>
        )}
      </div>
      <ul className="log__list" aria-live="polite">
        {!items.length && <li className="log__empty">No decisions yet.</li>}
        <AnimatePresence initial={false}>
          {items.map((e) => {
            const k = KIND[e.kind] || KIND.normal;
            return (
              <motion.li key={e.id} className="log__item" layout initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.35 }}>
                <span className="log__icon" style={{ background: `color-mix(in srgb, ${k.c} 15%, transparent)`, color: k.c }}>
                  <k.Icon />
                </span>
                <span>
                  {e.text}
                  <br />
                  <span className="log__time num">{mmss(e.t)}</span>
                </span>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
    </div>
  );
}
