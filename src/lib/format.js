export const mmss = (s) => {
  const v = Math.max(0, Math.floor(s));
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;
};
export const kbps = (v) => (v == null ? '–' : v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)} Mbps` : `${Math.round(v)} kbps`);
export const ms = (v) => (v == null ? '–' : `${Math.round(v)} ms`);

export const MODE_META = {
  normal: { label: 'Clear', color: 'var(--clear)', ink: 'var(--clear-ink)' },
  prepare: { label: 'Preparing', color: 'var(--prepare)', ink: 'var(--prepare-ink)' },
  degraded: { label: 'Degraded', color: 'var(--degraded)', ink: 'var(--degraded-ink)' },
  offline: { label: 'Offline', color: 'var(--offline)', ink: 'var(--offline-ink)' },
};

import { useEffect, useRef, useState } from 'react';

export function useSize() {
  const ref = useRef(null);
  const [size, setSize] = useState({ width: 800, height: 0 });
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setSize({ width: e.contentRect.width, height: e.contentRect.height }));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
