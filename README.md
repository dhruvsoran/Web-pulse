# WebPulse

**The web app that knows the tunnel is coming.** WebPulse predicts bad connections before they happen and prepares the app, so people keep working when the network drops.

Built for **SNH'26, Web Development track, challenge SNH-WD-04 (WebPulse: Predictive Network-Aware Application)**.

It predicts in two independent ways:
1. **Signal-trend forecast.** A model trained in Python reads how latency, bandwidth and failures are changing. Median warning is 9 s.
2. **Route Memory** (what sets it apart). The device remembers *where* the connection died on earlier trips (metro tunnels, lifts, highway gaps) and prepares before reaching that place again, using GPS on real trips. This catches sudden drops that no signal model can see.

## How it covers the challenge

| Challenge asks for | Where it is |
|---|---|
| Network monitoring | Real 1 Hz round-trip probes (`/api/ping`), real download speed tests (`/api/speed`), Network Information API, online/offline events |
| Connectivity prediction | Trend model (15 s horizon) plus Route Memory, combined as independent evidence |
| Proactive resource management | When trouble is forecast: prefetch the next orders and maps, flush the outbox, request lean JSON (5 KB instead of 66 KB) and low-res maps (1 KB instead of 100 KB) |
| Adaptive API calls and computation placement | ETA runs on the device instead of calling `/api/eta`; adaptive timeouts; only important uploads, two at a time, when degraded |
| Media quality and compression | Proof photos re-encoded smaller on the device; uploads gzip-compressed on the device (`CompressionStream`) and unpacked by the server |
| Adaptive synchronization | Location every 5 s when healthy, 15 s batches when at risk; analytics deferred; durable priority outbox with backoff |
| Offline capability | Outbox and cache survive reloads (localStorage); service worker keeps the app shell available offline |
| Measurable improvement under simulated degradation | Side-by-side test plus 4-layer benchmark (`npm run benchmark`), and bad-trip replays over real requests |

## Console

| View | Contents |
|---|---|
| **Overview** | Benchmark KPIs, live connection, backend receipts, forecast and Route Memory summaries |
| **Live app** | Working rider client on the live network and real API. WebPulse enable switch, network sources (live, signal fade, metro tunnel, stadium congestion replayed over real requests), connection gauges, active policies, server receipts, enabled-vs-disabled session table |
| **Simulation** | Standard client vs WebPulse client on an identical simulated network across 4 profiles; Route Memory switch, decision log, network/forecast chart, scored report, layer contribution; **Import trips** replays recorded trips |
| **Route Memory** | Location, trip recorder (download or copy JSON), learned failure cells and confirmed dead spots |
| **Model** | Metrics, pipeline, feature weights, configuration |
| **Benchmark** | Anticipation coverage and per-profile 4-layer tables |

Light and dark themes; responsive layout.

## Results (simulated trips, 5 seeded runs each, normal app vs WebPulse)

| Trip | Waiting on spinners | Deliveries | Error screens | Data |
|---|---|---|---|---|
| Metro commute | 90 s → 12 s (−86%) | 10.2 → 15.6 (+53%) | 0.2 → 0 | −13% |
| Office to street (lift) | 45 s → 10 s (−78%) | 11.4 → 13.8 (+21%) | 0 → 0 | −21% |
| Highway drive | 78 s → 13 s (−84%) | 9.4 → 14.0 (+49%) | 0.2 → 0 | −29% |
| Stadium crowd | 96 s → 25 s (−74%) | 8.2 → 13.6 (+66%) | 1.4 → 0 | −14% |

**Each layer measured on its own** (highway): 78 s waiting for the normal app, 38 s for reactive offline-first, 25 s with the trend forecast, 13 s with Route Memory added. Route Memory raises the share of slowdowns prepared for from 10/15 to 15/15 on the highway, and from 9/10 to 10/10 on the office trip (the lift gives no warning). See [`docs/benchmark.md`](docs/benchmark.md).

**Trend model** (150 unseen traces): warns about 76% of degradations at least 2 s ahead, with a median of 9 s; 75% of alerts are followed by real trouble; ROC AUC 0.80.

## Architecture

```
 Browser                                                        Server (Vercel functions)
 ┌───────────────────────── WebPulse SDK ─────────────────────┐  ┌──────────────────────────┐
 │ probes 1 Hz ──┐                                            │  │ /api/ping   probes       │
 │ speed test ───┼─▶ features ─▶ trend model ─┐               │  │ /api/speed  throughput   │
 │ GPS ──────────┴─▶ Route Memory (on device) ─┴▶ mode machine │  │ /api/orders full or lean │
 │                                                │            │  │ /api/map    high or low  │
 │  prefetch · cache · outbox · gzip · lean · on-device ETA ◀─┘ │  │ /api/eta    server ETA   │
 └──────────────────────────────┬─────────────────────────────┘  │ /api/deliveries (gzip ok) │
                                │      real HTTP                 │ /api/sync   batched      │
                                └───────────────────────────────▶│ storage: memory or Neon  │
                                                                 └──────────────────────────┘
```

| Path | Role |
|---|---|
| `src/sdk/webpulse.js` | The SDK: probes, speed tests, forecast, modes, `prefetchOnRisk`, `fetch` with cache, `enqueue` outbox with gzip, GPS Route Memory, trip recorder |
| `src/sdk/shaper.js` | Replays a network pattern over real `fetch` calls (for the replay buttons) |
| `src/sdk/mockServer.js` | In-browser copy of the API, used only when no server answers (for example the single-file preview) |
| `api/*.js` | Backend routes; `api/_store.js` uses Neon Postgres when `DATABASE_URL` is set, otherwise memory |
| `src/shared/data.js` | Orders, maps and the ETA function, shared by server and device |
| `src/engine/monitor.js` | Features and `predictRisk()`, shared by browser, simulator and training |
| `src/engine/memory.js`, `geomemory.js` | Route Memory for fixed routes and for real GPS |
| `src/engine/realtrip.js` | Turns recorded trips into replayable traces |
| `src/engine/clients.js`, `sim.js`, `link.js`, `traces.js` | The side-by-side simulator |
| `src/live/` | The real rider app and its section |
| `ml/train.py`, `scripts/` | Training, dataset generation, benchmark, synthetic sample trips |
| `tests/` | `npm test`: model, Route Memory, simulator, recorded trips, API |

## SDK reference

`src/sdk/webpulse.js` is the engine behind the Live app. It has no runtime dependencies.

```js
import { createWebPulse } from './sdk/webpulse.js';

const pulse = createWebPulse();
pulse.prefetchOnRisk(() => ['/api/orders?fields=lean', `/api/map?id=${next}&q=low`]);
pulse.on('mode', (mode) => (document.body.dataset.network = mode));
pulse.enqueue({ url: '/api/deliveries', body: proof, priority: 'critical' });
const orders = await (await pulse.fetch('/api/orders')).json();
pulse.enableGeolocation();
pulse.start();
```

| Method | Purpose |
|---|---|
| `createWebPulse(options)` | Creates a runtime. Options: `base`, `probePath`, `speedPath`, `interval`, `speedEvery`, `storageKey`, `routeMemory`, `geoMinTrips`, `transport` |
| `start()` / `stop()` | Starts or stops probing, speed tests, forecasting and outbox draining |
| `on(event, cb)` | Events: `mode`, `tick`, `forecast`, `synced`, `prefetched`, `zone`. Returns an unsubscribe function |
| `prefetchOnRisk(fn)` | URLs to fetch and cache when entering prepare mode |
| `fetch(url, init, { cache })` | Read with adaptive timeout; served from cache when degraded, offline or failing |
| `enqueue({ url, body, priority, compress })` | Durable write; priorities `critical`, `normal`, `low`; gzip on device when the link is weak |
| `whenOnline()` | Resolves when the link leaves offline mode |
| `enableGeolocation()` / `position(pos)` | Feeds Route Memory with GPS fixes or route progress |
| `record(on)` | Starts recording; `record(false)` returns the trip |
| `state` / `lean` | Current snapshot; `lean` is true in any mode other than normal |

## API reference

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/ping` | Probe target, no-store |
| GET | `/api/speed?kb=64` | Incompressible payload for throughput tests (4 to 512 KB) |
| GET | `/api/orders[?fields=lean]` | Order list; lean is about 5 KB versus 66 KB |
| GET | `/api/orders?id=1041[&fields=lean]` | Single order |
| GET | `/api/map?id=1041&q=high\|low` | Map tile, about 100 KB or 1 KB |
| GET | `/api/eta?id=1041` | Server ETA; the same function runs on the device |
| POST | `/api/deliveries` | Proof of delivery; accepts `x-webpulse-encoding: gzip` |
| GET | `/api/deliveries` | Recent receipts and totals |
| POST | `/api/sync` | Batched location or analytics |

## Run it

```bash
npm install
npm run dev       # http://localhost:5173  (front end and /api together)
npm test          # 10 tests
```

Retrain and re-benchmark (needs Python 3 with scikit-learn, pandas and numpy):

```bash
npm run dataset && npm run train && npm run benchmark
```

Deploy: see [`docs/DEPLOY.md`](docs/DEPLOY.md). In short, import the repo on Vercel and deploy; `/api` becomes serverless functions automatically.

## Testing it on a real network

- `npm run dev` talks to `localhost`, which answers in about 1 ms whatever your Wi-Fi does. Turning Wi-Fi off still shows Offline, but a weak signal won't show up. **Use the deployed URL for real-signal tests.**
- On the deployed site: open **Live app**, tap around, then turn Wi-Fi off, walk away from the router, use DevTools throttling, or press a replay button. Switch WebPulse off and repeat; the table under the phone compares the two.
- On a phone: open the deployed URL on mobile data, open **Route Memory**, press **Enable location** and **Start recording**, and ride a route with dead spots. Recordings download as JSON. Load two or three in **Simulation → Import trips**.
- `samples/` holds three **synthetic** example trips in the recorder's format, so the importer can be tried right away. They are generated, not recorded, and the app labels them as synthetic.

## Honest notes

- Simulation and the benchmark use a simulated network, so every version of the app faces identical conditions. That is the only way to measure fairly; the challenge asks for exactly this.
- The real app runs on the real network and the real API. Its replay buttons apply a recorded network pattern to real requests.
- Browsers cannot read Wi-Fi or cell signal strength. WebPulse measures what a weak signal does: slower answers, lower throughput, failures.
- The trend model was trained on synthetic traces. Recorded trips let you measure how it does on real data.
- Without `DATABASE_URL`, the server keeps data in memory, which lasts as long as the server instance. Set up Neon (free) for durable storage.

## Third-party disclosure and AI use

Disclosed as required by the SNH'26 rules on AI and third-party tools.

| Category | What is used | Role |
|---|---|---|
| Frameworks and libraries | React, React DOM, Vite, @vitejs/plugin-react, vite-plugin-singlefile | Frontend and build |
| UI libraries | Framer Motion, lucide-react, @fontsource-variable/geist | Animation, icons, typeface |
| Database client | @neondatabase/serverless | Optional Neon Postgres storage |
| Cloud services | Vercel (hosting, serverless functions); Neon (optional Postgres) | Deployment and storage |
| Browser APIs | Fetch, CompressionStream, Geolocation, Network Information, Service Worker, localStorage | Platform features, no external service |
| ML libraries | scikit-learn, pandas, numpy (Python) | Training and evaluating the forecast model |
| Model | Own logistic-regression model trained in this repo (`ml/train.py`), exported to `src/engine/model.json` | No pre-trained or hosted AI model is used at runtime |
| Datasets | Synthetic network traces generated in this repo (`scripts/gen-dataset.mjs`); no external or personal data | Training and evaluation |
| External APIs | None; the app calls only its own `/api` routes | |
| AI assistance | Claude (Anthropic) was used as a coding assistant during development | All code is in this repository and its design is documented here |

The concept, Route Memory, the forecast model, the backend and the console were created for this hackathon. Open-source packages are used under their own licences.
