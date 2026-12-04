"""Train the WebPulse connectivity predictor.

Task: given what the client has measured over the last ~10 s, predict
whether the connection will become degraded (offline, < 300 kbps or
> 900 ms RTT) within the next 15 seconds.

The model is a standardised logistic regression so it can run in the
browser in a few lines of JS (see src/engine/monitor.js:predictRisk).
A gradient-boosted model is trained alongside it as a reference point.

    node scripts/gen-dataset.mjs
    python3 ml/train.py            -> src/engine/model.json
"""
import json
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import f1_score, precision_score, recall_score, roc_auc_score

ROOT = Path(__file__).resolve().parent.parent
# Only *change* features: trends, rises, drops, dips, failures. Absolute
# levels (is this Wi-Fi or 3G?) are left out on purpose so the model
# transfers to any baseline network instead of memorising the simulator's.
FEATURES = ["rttSlope", "rttSlopeShort", "rttRise", "downSlope", "downDrop", "downDip", "failRate"]

df = pd.read_csv(ROOT / "ml" / "dataset.csv")
ok = df[df.cur_ok == 1]  # the model only acts while the link still looks healthy
train, test = ok[ok.split == "train"], ok[ok.split == "test"]

mean = train[FEATURES].mean().values
std = train[FEATURES].std().values + 1e-9
Xtr = (train[FEATURES].values - mean) / std
Xte = (test[FEATURES].values - mean) / std
ytr, yte = train.label.values, test.label.values

# no class re-weighting: keeps the output a calibrated probability
lr = LogisticRegression(max_iter=2000, C=1.0)
lr.fit(Xtr, ytr)
p_te = lr.predict_proba(Xte)[:, 1]

p_tr = lr.predict_proba(Xtr)[:, 1]

gb = HistGradientBoostingClassifier(max_iter=200, learning_rate=0.08)
gb.fit(Xtr, ytr)
gb_auc = roc_auc_score(yte, gb.predict_proba(Xte)[:, 1])


HOLD = 8  # seconds the policy keeps "prepare" mode after the last alarm


def event_stats(split, frame, probs, threshold):
    """Event-level view: how much warning before each degradation onset,
    and how many alarms were raised that nothing followed."""
    frame = frame.assign(p=probs)
    full = df[df.split == split]
    leads, missed, alarms, false_alarms, seconds = [], 0, 0, 0, 0
    for trace, g in full.groupby("trace"):
        deg = g.set_index("t").degraded
        seconds += len(deg)
        onsets = [t for t in deg.index[1:] if deg[t] == 1 and deg.get(t - 1, 1) == 0]
        pr = frame[frame.trace == trace].set_index("t").p
        for o in onsets:
            # warning must arrive at least 2 s before the onset to be useful
            window = pr[(pr.index >= o - 15) & (pr.index <= o - 2)]
            hits = window[window >= threshold]
            if len(hits):
                leads.append(o - hits.index.min())
            else:
                missed += 1
        # Alarm episodes, merged the same way the app's policy holds an alert
        # for HOLD seconds after the last high-risk reading.
        hit_t = list(pr.index[pr >= threshold])
        starts = [t for i, t in enumerate(hit_t) if i == 0 or t - hit_t[i - 1] > HOLD]
        for st in starts:
            alarms += 1
            if not any(st < o <= st + 20 for o in onsets):
                false_alarms += 1
    return leads, missed, alarms, false_alarms, seconds


# Threshold: the lowest one (most warning) whose alarms are right at least
# 70% of the time on the TRAINING traces. Prepare-mode actions are cheap,
# but alerts that cry wolf would waste data and battery.
thr = 0.85
for t in np.arange(0.3, 0.86, 0.02):
    l, m, a, fa, sec = event_stats("train", train, p_tr, t)
    if a and 1 - fa / a >= 0.7:
        thr = float(round(t, 2))
        break

leads, missed, alarms, false_alarms, seconds = event_stats("test", test, p_te, thr)
caught = len(leads)
metrics = {
    "auc": round(float(roc_auc_score(yte, p_te)), 3),
    "precision": round(float(precision_score(yte, p_te >= thr)), 3),
    "recall": round(float(recall_score(yte, p_te >= thr)), 3),
    "f1": round(float(f1_score(yte, p_te >= thr)), 3),
    "eventsCaught": round(caught / max(1, caught + missed), 3),
    "medianLeadSeconds": float(np.median(leads)) if leads else 0.0,
    "meanLeadSeconds": round(float(np.mean(leads)), 1) if leads else 0.0,
    "alarmPrecision": round(1 - false_alarms / max(1, alarms), 3),
    "falseAlarmsPerHour": round(false_alarms / (seconds / 3600), 1),
    "gbReferenceAuc": round(float(gb_auc), 3),
    "trainRows": int(len(train)),
    "testRows": int(len(test)),
    "trainTraces": int(train.trace.nunique()),
    "testTraces": int(test.trace.nunique()),
}

model = {
    "name": "webpulse-degradation-15s",
    "horizonSeconds": 15,
    "features": FEATURES,
    "mean": [round(float(v), 6) for v in mean],
    "std": [round(float(v), 6) for v in std],
    "coef": [round(float(v), 6) for v in lr.coef_[0]],
    "intercept": round(float(lr.intercept_[0]), 6),
    "threshold": round(thr, 3),
    "metrics": metrics,
}
(ROOT / "src" / "engine" / "model.json").write_text(json.dumps(model, indent=2))

print("threshold", round(thr, 3))
for t in [0.35, 0.4, 0.45, 0.5, 0.55, 0.6]:
    l, m, a, fa, sec = event_stats("test", test, p_te, t)
    print(f"  thr {t}: caught {len(l)/(len(l)+m):.2f} lead {np.mean(l):.1f}s  alarm precision {1-fa/max(1,a):.2f}  false/h {fa/(sec/3600):.1f}")
for k, v in metrics.items():
    print(f"{k:>20}: {v}")
print("coefficients:")
for f, c in sorted(zip(FEATURES, lr.coef_[0]), key=lambda x: -abs(x[1])):
    print(f"{f:>12}: {c:+.3f}")
