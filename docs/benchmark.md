# WebPulse benchmark

Average of 5 seeded runs per scenario. Same network trace and same rider behaviour for every column. Each column adds one layer to the one before it.

## Metro commute

| Metric | Standard app | Reactive offline-first | + signal-trend forecast | + Route Memory (full WebPulse) | Full vs standard |
|---|---:|---:|---:|---:|---:|
| Deliveries completed | 10.2 | 12.4 | 15.6 | 15.6 | +53% |
| Time stuck waiting (s) | 90 | 60 | 12 | 12 | -86% |
| p95 wait per action (s) | 24.5 | 11.1 | 0.8 | 0.8 | -97% |
| Actions stalled > 2 s | 3.8 | 3.4 | 0.2 | 0.0 | -100% |
| Error screens shown | 0.2 | 0.0 | 0.0 | 0.0 | -100% |
| Failed network requests | 12.6 | 6.2 | 4.6 | 5.2 | -59% |
| Location updates delivered (%) | 90 | 100 | 100 | 100 | +12% |
| Data used (MB) | 6.86 | 6.41 | 6.59 | 5.94 | -13% |

Prepared 2 s or more ahead of 15/15 slowdowns with the trend model alone, 15/15 with Route Memory added (average head start 17 s, 0.0 unneeded preparations per run). Proof photos still waiting to sync at the end: 0.0.

## Office to street

| Metric | Standard app | Reactive offline-first | + signal-trend forecast | + Route Memory (full WebPulse) | Full vs standard |
|---|---:|---:|---:|---:|---:|
| Deliveries completed | 11.4 | 13.2 | 13.8 | 13.8 | +21% |
| Time stuck waiting (s) | 45 | 24 | 12 | 10 | -78% |
| p95 wait per action (s) | 6.6 | 1.0 | 0.8 | 0.8 | -88% |
| Actions stalled > 2 s | 3.2 | 1.6 | 0.0 | 0.0 | -100% |
| Error screens shown | 0.0 | 0.0 | 0.0 | 0.0 | 0% |
| Failed network requests | 0.8 | 2.2 | 1.6 | 1.4 | +75% |
| Location updates delivered (%) | 100 | 100 | 99 | 99 | -0% |
| Data used (MB) | 7.38 | 6.68 | 6.23 | 5.83 | -21% |

Prepared 2 s or more ahead of 9/10 slowdowns with the trend model alone, 10/10 with Route Memory added (average head start 24 s, 0.4 unneeded preparations per run). Proof photos still waiting to sync at the end: 0.0.

## Highway drive

| Metric | Standard app | Reactive offline-first | + signal-trend forecast | + Route Memory (full WebPulse) | Full vs standard |
|---|---:|---:|---:|---:|---:|
| Deliveries completed | 9.4 | 12.2 | 13.2 | 14.0 | +49% |
| Time stuck waiting (s) | 78 | 38 | 25 | 13 | -84% |
| p95 wait per action (s) | 18.1 | 4.4 | 3.5 | 1.0 | -95% |
| Actions stalled > 2 s | 6.6 | 2.8 | 1.2 | 0.2 | -97% |
| Error screens shown | 0.2 | 0.0 | 0.0 | 0.0 | -100% |
| Failed network requests | 3.8 | 3.2 | 8.2 | 2.6 | -32% |
| Location updates delivered (%) | 99 | 100 | 100 | 100 | +1% |
| Data used (MB) | 6.35 | 4.38 | 4.98 | 4.49 | -29% |

Prepared 2 s or more ahead of 10/15 slowdowns with the trend model alone, 15/15 with Route Memory added (average head start 22 s, 0.0 unneeded preparations per run). Proof photos still waiting to sync at the end: 0.0.

## Stadium crowd

| Metric | Standard app | Reactive offline-first | + signal-trend forecast | + Route Memory (full WebPulse) | Full vs standard |
|---|---:|---:|---:|---:|---:|
| Deliveries completed | 8.2 | 12.6 | 13.6 | 13.6 | +66% |
| Time stuck waiting (s) | 96 | 41 | 25 | 25 | -74% |
| p95 wait per action (s) | 23.0 | 7.1 | 1.8 | 1.8 | -92% |
| Actions stalled > 2 s | 6.6 | 3.4 | 2.2 | 2.2 | -67% |
| Error screens shown | 1.4 | 0.0 | 0.0 | 0.0 | -100% |
| Failed network requests | 6.0 | 3.6 | 9.0 | 9.0 | +50% |
| Location updates delivered (%) | 97 | 100 | 100 | 100 | +3% |
| Data used (MB) | 5.85 | 4.83 | 5.05 | 5.05 | -14% |

Prepared 2 s or more ahead of 10/10 slowdowns with the trend model alone, 10/10 with Route Memory added (average head start 12 s, 0.6 unneeded preparations per run). Proof photos still waiting to sync at the end: 0.0.
