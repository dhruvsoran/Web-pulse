import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, CloudOff, Camera, RefreshCw, Radar, Gauge, MapPinned } from 'lucide-react';
import { ORDER_IDS } from '../engine/clients.js';
import { signalBars } from '../engine/link.js';

const NAMES = ['Aarav Mehta', 'Diya Sharma', 'Kabir Rao', 'Ishita Verma', 'Rohan Gupta', 'Meera Iyer', 'Arjun Nair', 'Sara Khan', 'Vivaan Joshi', 'Ananya Das', 'Kunal Bhatia', 'Riya Kapoor'];
const AREAS = ['Sector 18, Noida', 'Shastri Nagar', 'Begum Bridge', 'Civil Lines', 'Saket', 'Pallavpuram', 'Abu Lane', 'Garh Road', 'Kanker Khera', 'Modipuram', 'Jagriti Vihar', 'Ganga Nagar'];
const person = (id) => ({ name: NAMES[id % NAMES.length], area: AREAS[(id * 7) % AREAS.length] });

const netLabel = (s) => (s.offline ? '' : s.down > 15000 ? 'Wi-Fi' : s.down > 5000 ? '4G' : s.down > 800 ? '3G' : 'E');

function MapTile({ id, low }) {
  const r = (n) => ((id * 9301 + n * 49297) % 233280) / 233280;
  const roads = Array.from({ length: 5 }, (_, i) => 20 + i * 42 + r(i) * 14);
  const cols = Array.from({ length: 4 }, (_, i) => 18 + i * 62 + r(i + 9) * 18);
  const pts = [[20, 170], [cols[1], roads[3]], [cols[2], roads[2]], [cols[2] + 30, roads[1]], [cols[3], roads[0] + 10]];
  return (
    <div className={`map ${low ? 'map--low' : ''}`}>
      <svg viewBox="0 0 248 190" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <rect width="248" height="190" fill="#e3e9f1" />
        <rect x={cols[0] + 10} y={roads[1] + 8} width="40" height="26" rx="4" fill="#cfe9d8" />
        <rect x={cols[2] + 12} y={roads[3] + 6} width="54" height="30" rx="4" fill="#cfe9d8" />
        {roads.map((y, i) => <line key={i} x1="0" x2="248" y1={y} y2={y} stroke="#fff" strokeWidth={i === 2 ? 7 : 4} />)}
        {cols.map((x, i) => <line key={i} y1="0" y2="190" x1={x} x2={x} stroke="#fff" strokeWidth={i === 1 ? 7 : 4} />)}
        <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke="#0f8a7e" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx={pts[0][0]} cy={pts[0][1]} r="6" fill="#142034" stroke="#fff" strokeWidth="2" />
        <path d={`M${pts[4][0]},${pts[4][1]} m0,-2 c-6,-9 -12,-12 -12,-19 a12,12 0 0 1 24,0 c0,7 -6,10 -12,19z`} fill="#e5484d" />
      </svg>
      <span className="map__q">{low ? 'Low-res tile, 38 KB' : 'Full map, 160 KB'}</span>
    </div>
  );
}

const BANNER_ICON = { prepare: Radar, memory: MapPinned, degraded: Gauge, offline: CloudOff, sync: RefreshCw };

export default function Phone({ client, t }) {
  const ui = client.ui;
  const sample = client.link.sample(t);
  const bars = signalBars(sample);
  const clock = 14 * 60 + 5 + Math.floor(t / 60);
  const id = ui.orderId ?? ORDER_IDS[0];
  const p = person(id);
  const done = client.metrics.deliveries;
  const waitFor = ui.waiting ? t - ui.waitingSince : 0;
  const showOverlay = ui.waiting && waitFor > 0.35;
  const showError = ui.error && t - ui.errorAt < 3;
  const showFlash = !showError && ui.flash && t - ui.flashAt < 2.2;
  const pulse = client.kind === 'pulse';
  const cached = pulse && client.cache.get(`map/${id}`);
  const lowMap = pulse ? cached ? cached.quality === 0 : client.mode !== 'normal' : false;
  const banner = pulse ? ui.banner : null;
  const BIcon = banner ? BANNER_ICON[banner.tone] : null;

  const waitText = !pulse
    ? ui.screen === 'deliver' ? 'Uploading proof photo…' : ui.screen === 'chat' ? 'Sending message…' : 'Loading…'
    : ui.waitLabel || 'Loading…';

  return (
    <div className="phone">
      <div className="phone__notch" />
      <div className="phone__screen">
        <div className="phone__status">
          <span className="num">{Math.floor(clock / 60)}:{String(clock % 60).padStart(2, '0')}</span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 11 }}>{netLabel(sample)}</span>
            <span className="bars" aria-label={`${bars} of 4 signal bars`}>
              {[4, 6, 8, 11].map((h, i) => <i key={i} className={i < bars ? '' : 'off'} style={{ height: h }} />)}
            </span>
          </span>
        </div>
        <div className="phone__bar">
          <span className="phone__app">Rider</span>
          {pulse && ui.outbox > 0 ? <span className="outbox num">{ui.outbox} to sync</span> : <span style={{ fontSize: 12, color: '#66748c' }}>{done} delivered</span>}
        </div>
        <AnimatePresence initial={false}>
          {banner && (
            <motion.div key={banner.tone} className={`banner banner--${banner.tone}`} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.25 }}>
              {BIcon && <BIcon />} {banner.text}
            </motion.div>
          )}
        </AnimatePresence>

        <div className="phone__body">
          {ui.screen === 'list' && (
            <div>
              {ORDER_IDS.slice(done, done + 5).map((oid, i) => {
                const pp = person(oid);
                return (
                  <div className="order" key={oid}>
                    <div className="order__id">#{String(oid).slice(-2)}</div>
                    <div>
                      <div className="order__name">{pp.name}</div>
                      <div className="order__meta">{pp.area}</div>
                    </div>
                    <span className={`order__tag ${i === 0 ? 'order__tag--next' : ''}`}>{i === 0 ? 'Next' : `${(i + 1) * 6} min`}</span>
                  </div>
                );
              })}
            </div>
          )}
          {ui.screen === 'detail' && (
            <div>
              <MapTile id={id} low={lowMap} />
              <div className="pcard">
                <b>{p.name}</b>
                {p.area}
                <div className="pcard__row">
                  <span>Order #{id}</span>
                  <span>
                    ETA {6 + (id % 9)} min {pulse && client.mode !== 'normal' && <span className="chip">on-device</span>}
                  </span>
                </div>
              </div>
            </div>
          )}
          {ui.screen === 'chat' && (
            <div>
              <div className="bubble bubble--in">Please ring the bell twice, the intercom is broken.</div>
              <div className="bubble">Sure, reaching in 5 minutes.</div>
            </div>
          )}
          {ui.screen === 'deliver' && (
            <div>
              <div className="proof">
                <div>
                  <Camera style={{ display: 'block', margin: '0 auto 4px' }} />
                  Proof photo for #{id}
                  <br />
                  {pulse && client.mode !== 'normal' ? 'Compressed on device, 110 KB' : 'Original, 420 KB'}
                </div>
              </div>
              <button className="cta" tabIndex={-1}>Mark as delivered</button>
            </div>
          )}

          <AnimatePresence>
            {showOverlay && (
              <motion.div className="overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <div>
                  <div className="spinner" />
                  <div className="overlay__label">{waitText}</div>
                  <div className="overlay__time num">{waitFor.toFixed(1)} s</div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          <AnimatePresence>
            {showError && (
              <motion.div key={`e${ui.errorAt}`} className="toast toast--error" initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }}>
                <AlertTriangle /> {ui.error}
              </motion.div>
            )}
            {showFlash && (
              <motion.div key={`f${ui.flashAt}`} className="toast toast--ok" initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }}>
                <CheckCircle2 /> {ui.flash}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
