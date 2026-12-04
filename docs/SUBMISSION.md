# SNH'26 submission: WebPulse

Copy these fields into https://snh.hiringspectov.com/submission/

**Track:** Web Development (Track 2)
**Challenge:** SNH-WD-04, WebPulse (Predictive Network-Aware Application)
**Project title:** WebPulse: the web app that knows the tunnel is coming

## Problem statement
Web apps react to bad networks only after the damage is done: a request hangs, a spinner runs for 20 seconds, an upload fails and work is retyped. In India this happens many times a day, in metro tunnels, lifts, highway gaps and crowded stadiums. Two kinds of warning exist before it happens. The signal drifts (latency creeps up, bandwidth slides), and the place repeats (the same tunnel on the same commute). Apps use neither.

## Solution overview
WebPulse is an SDK, a backend and a working rider app. In the browser, it measures the real connection every second (round-trip probes and periodic download speed tests) and predicts degradation in two independent ways:
1. **Signal-trend forecast:** a model trained in Python on seven change-features estimates the chance the link degrades within 15 s. Median warning is 9 s.
2. **Route Memory:** using GPS, the device remembers where the link died on earlier trips and looks ahead along the current heading. This catches sudden drops (a lift, a tunnel mouth) that no signal model can see.

When trouble is forecast, the app prefetches the next orders and low-res maps, flushes queued uploads, asks the API for lean JSON (5 KB instead of 66 KB), re-encodes photos smaller and gzips uploads on the device, computes ETA on the device instead of calling the server, and batches location sync. While degraded or offline, writes go to a durable priority outbox and reads come from cache. Everything drains automatically when the link returns.

## Key features
1. Two-signal prediction: trend model plus Route Memory.
2. A real rider app on the real network and real API, with a WebPulse on/off switch, a live "what the server received" panel, and an on/off comparison.
3. Bad-network replays (fading signal, metro tunnel, stadium crowd) applied to real requests.
4. Trip recorder: record real commutes with GPS, then replay them in Simulation.
5. Simulation of a standard client and WebPulse with a scored report and a 4-layer ablation benchmark.
6. Reusable SDK (`createWebPulse`, documented in the README): `prefetchOnRisk`, `on('mode')`, `enqueue`, `fetch`, `enableGeolocation`, `record`.
7. Serverless backend (Vercel) with optional Neon Postgres; gzip-aware uploads; lean and full payloads; low and high map tiles.
8. Product console (Overview, Live app, Simulation, Route Memory, Model, Benchmark), offline app shell, light and dark themes, responsive layout and 10 automated tests.

## Measured improvement (simulated trips, 5 runs each, normal app vs WebPulse)
- Time stuck on spinners: −74% to −86%
- Deliveries completed in the same time: +21% to +66%
- Error screens: zero with WebPulse on every trip
- Mobile data: −13% to −29%
- Route Memory alone: highway slowdowns prepared for rose from 10/15 to 15/15; waiting fell from 25 s to 13 s.

## Technology stack
React 19, Vite, Framer Motion, Lucide. Browser APIs: Fetch, CompressionStream, Geolocation, Network Information, localStorage and a service worker. Backend: Vercel serverless functions (Node), optional Neon Postgres (`@neondatabase/serverless`). ML: Python (scikit-learn, pandas, numpy), exported to JSON for in-browser inference. Tests: `node:test`.

## Architecture / workflow
Sense (probes, speed tests, GPS) → Features → Trend forecast + Route Memory → Mode machine (normal, prepare, degraded, offline, with an 8 s hold) → Actions (prefetch, cache, outbox, gzip, lean payloads, low-res media, on-device ETA, adaptive sync) → Backend API. See the README diagram.

## AI / model / dataset details
- Dataset: 700 synthetic network traces (550 train, 150 test) built from realistic segments with AR(1) jitter. About 167k labelled seconds.
- Model: logistic regression on 7 change-features, without class reweighting so outputs stay calibrated. AUC 0.80; a gradient-boosted reference reached 0.84. Logistic regression was kept because it is explainable and runs in the browser as 7 multiply-adds.
- Threshold: chosen on training traces as the lowest value whose alerts are right at least 70% of the time.
- Route Memory: dead-spot cells of about 130 m (GPS), kept after being seen on 2 separate trips; stored only on the device.
- The trip recorder makes it possible to evaluate the model on real recordings.
- AI coding assistance was used during development. I can explain every module.

## Links
- GitHub: https://github.com/dhruvsoran/Web-pulse
- Live demo: <add your Vercel URL>
- Demo video: <add your video URL>
