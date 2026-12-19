# Sanjeevani - training script for Kaggle (CPU only, ~2-4 minutes)
# Input: Kaggle dataset containing telemetry.csv.gz (from `npm run dataset`)
# Output (in /kaggle/working): anomaly_model.json, fault_classifier.json,
#         parity_vectors.json, model_card.json
import glob, json, math, time
import numpy as np, pandas as pd, sklearn
from sklearn.ensemble import IsolationForest
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import precision_recall_fscore_support, accuracy_score, confusion_matrix

SEED = 42
path = glob.glob('/kaggle/input/**/telemetry.csv*', recursive=True)[0]
df = pd.read_csv(path)
print(df.shape, df['service'].value_counts().to_dict())

# Split by episode to avoid leakage (70/15/15)
rng = np.random.default_rng(SEED)
eps = df['episode'].unique(); rng.shuffle(eps)
n = len(eps)
split = {e: ('train' if i < 0.7*n else 'val' if i < 0.85*n else 'test') for i, e in enumerate(eps)}
df['split'] = df['episode'].map(split)

def export_iforest(m, feats):
    trees = []
    for est, fidx in zip(m.estimators_, m.estimators_features_):
        t = est.tree_
        trees.append({
            "feature":   [int(fidx[f]) if f >= 0 else -1 for f in t.feature],
            "threshold": [float(x) for x in t.threshold],
            "left":      t.children_left.tolist(),
            "right":     t.children_right.tolist(),
            "n":         t.n_node_samples.tolist(),
        })
    return {"features": feats, "max_samples": int(m.max_samples_), "offset": float(m.offset_), "trees": trees}

anomaly, classifier, parity, card = {}, {}, {}, {"sklearn": sklearn.__version__, "seed": SEED,
                                                  "created": time.strftime('%Y-%m-%d'), "services": {}}

for svc, d in df.groupby('service'):
    feats = [c for c in d.columns if c.startswith('f_') and d[c].notna().all()]
    X = d[feats].to_numpy(dtype=np.float64)
    y_anom = d['is_anomalous'].to_numpy().astype(int)
    tr, va, te = (d['split'] == s for s in ('train', 'val', 'test'))
    tr, va, te = tr.to_numpy(), va.to_numpy(), te.to_numpy()

    # 1) Isolation Forest trained on normal rows only (novelty detection)
    iso = IsolationForest(n_estimators=50, max_samples=128, contamination='auto', random_state=SEED)
    iso.fit(X[tr & (y_anom == 0)])
    s_va = -iso.score_samples(X[va]); s_te = -iso.score_samples(X[te])
    best = max(np.quantile(s_va, np.linspace(0.5, 0.995, 200)),
               key=lambda th: precision_recall_fscore_support(y_anom[va], (s_va > th).astype(int),
                                                              average='binary', zero_division=0)[2])
    p, r, f1, _ = precision_recall_fscore_support(y_anom[te], (s_te > best).astype(int),
                                                  average='binary', zero_division=0)
    anomaly[svc] = {**export_iforest(iso, feats), "threshold": float(best)}

    # 2) Fault classifier on anomalous rows
    a = y_anom == 1
    y_f = d['fault'].to_numpy()
    sc = StandardScaler().fit(X[tr & a])
    clf = LogisticRegression(max_iter=3000, class_weight='balanced', C=1.0)
    clf.fit(sc.transform(X[tr & a]), y_f[tr & a])
    pred = clf.predict(sc.transform(X[te & a]))
    acc = accuracy_score(y_f[te & a], pred)
    labels = list(clf.classes_)
    cm = confusion_matrix(y_f[te & a], pred, labels=labels).tolist()
    classifier[svc] = {"features": feats, "classes": labels, "mean": sc.mean_.tolist(),
                       "scale": sc.scale_.tolist(), "coef": clf.coef_.tolist(),
                       "intercept": clf.intercept_.tolist()}

    # 3) Parity vectors: TypeScript must reproduce these numbers
    idx = rng.choice(np.where(te)[0], size=min(200, te.sum()), replace=False)
    parity[svc] = {"X": X[idx].tolist(),
                   "score_samples": iso.score_samples(X[idx]).tolist(),
                   "proba": clf.predict_proba(sc.transform(X[idx])).tolist()}

    card["services"][svc] = {"n_features": len(feats), "rows_train": int(tr.sum()),
        "anomaly_test": {"precision": round(p, 4), "recall": round(r, 4), "f1": round(f1, 4)},
        "classifier_test_accuracy": round(acc, 4), "classes": labels, "confusion_matrix": cm}
    print(svc, card["services"][svc]["anomaly_test"], "clf acc", round(acc, 4))

for name, obj in [("anomaly_model", anomaly), ("fault_classifier", classifier),
                  ("parity_vectors", parity), ("model_card", card)]:
    with open(f'/kaggle/working/{name}.json', 'w') as f:
        json.dump(obj, f, separators=(',', ':'))
print("Done. Download the 4 JSON files from the Output panel.")
