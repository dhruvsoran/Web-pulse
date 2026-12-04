import { useEffect, useState } from 'react';
import { Moon, Sun, LayoutDashboard, Smartphone, FlaskConical, MapPinned, BrainCircuit, BarChart3 } from 'lucide-react';
import { PulseProvider, usePulse } from './live/PulseContext.jsx';
import { ModePill } from './components/ui.jsx';
import OverviewView from './views/OverviewView.jsx';
import LiveView from './views/LiveView.jsx';
import SimulationView from './views/SimulationView.jsx';
import MemoryView from './views/MemoryView.jsx';
import ModelView from './views/ModelView.jsx';
import BenchmarkView from './views/BenchmarkView.jsx';

const ROUTES = [
  { id: 'overview', label: 'Overview', Icon: LayoutDashboard, View: OverviewView },
  { id: 'live', label: 'Live app', Icon: Smartphone, View: LiveView },
  { id: 'simulation', label: 'Simulation', Icon: FlaskConical, View: SimulationView },
  { id: 'memory', label: 'Route Memory', Icon: MapPinned, View: MemoryView },
  { id: 'model', label: 'Model', Icon: BrainCircuit, View: ModelView },
  { id: 'benchmark', label: 'Benchmark', Icon: BarChart3, View: BenchmarkView },
];

function Logo() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="var(--brand)" />
      <path d="M5 18h5l3-8 4 12 3-7h7" fill="none" stroke="var(--on-brand)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const routeFromHash = () => {
  const h = (typeof location !== 'undefined' ? location.hash : '').replace('#', '');
  return ROUTES.some((r) => r.id === h) ? h : 'overview';
};

const initialTheme = () => {
  try {
    const saved = localStorage.getItem('webpulse-theme');
    if (saved) return saved;
  } catch {
    /* storage blocked */
  }
  return document.documentElement.dataset.theme || 'light';
};

function Status() {
  const { backend, pstate } = usePulse();
  return (
    <div className="topbar__status">
      <span className="pill"><i style={{ background: backend ? (backend.real ? 'var(--clear)' : 'var(--prepare)') : 'var(--offline)' }} /> {backend ? (backend.real ? 'API connected' : 'Local emulation') : 'Connecting'}</span>
      <ModePill mode={pstate?.mode ?? 'normal'} label={pstate ? undefined : 'Starting'} />
    </div>
  );
}

export default function App() {
  const [route, setRoute] = useState(routeFromHash);
  const [theme, setTheme] = useState(initialTheme);
  useEffect(() => {
    const on = () => {
      setRoute(routeFromHash());
      document.querySelector('.main')?.scrollTo?.(0, 0);
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('webpulse-theme', theme);
    } catch {
      /* storage blocked */
    }
  }, [theme]);
  const current = ROUTES.find((r) => r.id === route);
  const next = theme === 'dark' ? 'light' : 'dark';

  return (
    <PulseProvider>
      <div className="shell">
        <aside className="side" aria-label="Main navigation">
          <a className="brand" href="#overview"><Logo /> WebPulse</a>
          <nav className="side__nav">
            {ROUTES.map(({ id, label, Icon }) => (
              <a key={id} href={`#${id}`} className={route === id ? 'active' : ''} aria-current={route === id ? 'page' : undefined}>
                <Icon /> <span>{label}</span>
              </a>
            ))}
          </nav>
          <div className="side__foot">SNH-WD-04<br />v1.0</div>
        </aside>
        <div className="main">
          <header className="topbar">
            <span className="topbar__crumb">{current.label}</span>
            <Status />
            <button className="theme-btn" onClick={() => setTheme(next)} aria-label={`Switch to ${next} theme`} title={`Switch to ${next} theme`}>
              {theme === 'dark' ? <Sun /> : <Moon />}
            </button>
          </header>
          <main>
            <current.View />
          </main>
        </div>
      </div>
    </PulseProvider>
  );
}
