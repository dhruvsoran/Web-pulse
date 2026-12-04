// Network shaper: replays a network trace (per-second RTT, bandwidth,
// loss, dead link) on top of REAL fetch calls. Used to show the real app
// under a bad trip on demand, and for the "fake a fading signal" button.
import { buildTrace } from '../engine/traces.js';

const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'));
    const id = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(id);
      reject(new DOMException('Aborted', 'AbortError'));
    }, { once: true });
  });

const bodySize = (b) => (b == null ? 0 : typeof b === 'string' ? new Blob([b]).size : b.byteLength ?? b.size ?? 0);

export function createShaper(trace, { base = (...a) => fetch(...a), speed = 1, onEnd } = {}) {
  const t0 = performance.now();
  let ended = false;
  const now = () => ((performance.now() - t0) / 1000) * speed;
  const sample = () => {
    const i = Math.floor(now());
    if (i >= trace.length) {
      if (!ended) {
        ended = true;
        onEnd?.();
      }
      return null;
    }
    return trace[i];
  };
  // a dead link: nothing moves until it comes back or the caller gives up
  const whileDead = async (signal) => {
    let s = sample();
    while (s && s.offline) {
      await sleep(250, signal);
      s = sample();
    }
  };

  const shaped = async (url, init = {}) => {
    let s = sample();
    if (!s) return base(url, init);
    await whileDead(init.signal);
    s = sample();
    if (!s) return base(url, init);
    if (Math.random() < s.loss * 0.6) {
      await sleep(s.rtt, init.signal);
      throw new TypeError('Failed to fetch (connection reset)');
    }
    await sleep(s.rtt, init.signal);
    const res = await base(url, init);
    const buf = await res.arrayBuffer();
    const bits = (buf.byteLength + bodySize(init.body)) * 8;
    let left = bits;
    // transfer time follows the bandwidth second by second
    while (left > 0) {
      await whileDead(init.signal);
      const cur = sample();
      if (!cur) break;
      const perTick = cur.down * 100; // bits per 100 ms at cur.down kbps
      left -= perTick;
      if (left > 0) await sleep(100, init.signal);
      else await sleep(Math.max(0, ((perTick + left) / perTick) * 100), init.signal);
    }
    return new Response(buf, { status: res.status, statusText: res.statusText, headers: res.headers });
  };
  shaped.progress = () => ({ t: now(), length: trace.length, sample: sample(), ended });
  shaped.trace = trace;
  return shaped;
}

// 4 s good, 16 s fading, 8 s dead, then recovery: the demo button.
export const fadeTrace = () =>
  buildTrace(
    [
      { type: 'hold', level: '4g', dur: 4 },
      { type: 'fade', to: 'edge', dur: 16 },
      { type: 'outage', dur: 8 },
      { type: 'ramp', to: '4g', dur: 4 },
    ],
    Math.floor(Math.random() * 1000),
  );
