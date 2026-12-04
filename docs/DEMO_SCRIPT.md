# Demo video script (about 3 minutes)

Record the deployed Vercel URL at 1440×900 in Chrome.

**0:00–0:20, Overview.** Problem in one line, then the KPI row: blocking wait −81%, deliveries +47%, zero error screens.

**0:20–1:20, Simulation.** Metro profile at 4×, Run. Narrate: Route Memory flags the tunnel ahead and prefetches; the standard client stalls in the tunnel while the WebPulse client works from cache and queues the proof; everything syncs on recovery. Press Results and show the layer-contribution table.

**1:20–2:20, Live app.** Deliver an order and show the server receipt. Choose **Signal fade**: risk rises, mode turns Preparing and the active policies switch on. Open the next order during the outage (served from cache), deliver it (held on device), and show the receipt after recovery. Disable WebPulse, go offline and show the error screen and the session table.

**2:20–2:45, Route Memory.** Recorder and learned cells. If you have recordings, import them in Simulation and run.

**2:45–3:00, Model and Benchmark.** Metrics, feature weights and the 4-layer benchmark table. Mention that the engine is a reusable SDK (README).
