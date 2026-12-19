/**
 * Loads the Kaggle-exported models from ml/exports/*.json. When they are
 * missing, falls back to a small hand-written placeholder so the app still runs.
 */
import fs from "node:fs";
import path from "node:path";
import { FAULT_IDS, SERVICE_IDS, SERVICES, faultsForService, metricSpec, type FaultId, type ServiceId } from "@/sim/catalog";
import { anomalyScore, type IForestModel } from "./iforest";
import { predictProba, type LogRegModel } from "./logreg";
import { featureDeviations, toVector } from "./features";

export type ModelCard = {
  sklearn: string;
  seed: number;
  created: string;
  trained_on?: string;
  services: Record<
    string,
    {
      n_features: number;
      rows_train: number;
      anomaly_test: { precision: number; recall: number; f1: number };
      classifier_test_accuracy: number;
      classes: string[];
      confusion_matrix: number[][];
    }
  >;
};

export type ServiceModel = {
  anomaly: (features: Record<string, number>) => number;
  threshold: number;
  classify: (features: Record<string, number>) => Partial<Record<FaultId, number>>;
};

export type ModelBundle = {
  kind: "trained" | "placeholder";
  card: ModelCard | null;
  services: Record<ServiceId, ServiceModel>;
};

/* ---------------- placeholder ---------------- */

const SIGNATURES: Record<FaultId, { metric: string; dir: 1 | -1 }[]> = {
  crash: [{ metric: "up", dir: -1 }],
  memory_leak: [{ metric: "mem_pct", dir: 1 }, { metric: "mem_slope_10", dir: 1 }],
  cpu_saturation: [{ metric: "cpu_pct", dir: 1 }],
  latency_spike: [{ metric: "latency_p95_ms", dir: 1 }],
  bad_deploy: [{ metric: "accuracy_proxy", dir: -1 }, { metric: "error_rate", dir: 1 }],
  data_drift: [{ metric: "drift_psi", dir: 1 }],
  provider_rate_limit: [{ metric: "rate_limited_pct", dir: 1 }],
  cost_spike: [{ metric: "cost_per_min", dir: 1 }, { metric: "cache_hit_rate", dir: -1 }],
  dependency_loss: [{ metric: "dependency_ok", dir: -1 }],
  failing_jobs: [{ metric: "job_fail_rate", dir: 1 }],
  stale_features: [{ metric: "freshness_min", dir: 1 }],
};

function placeholderModel(service: ServiceId): ServiceModel {
  const metrics = SERVICES[service].metrics;
  const faults = faultsForService(service);
  return {
    threshold: 0.35,
    anomaly(features) {
      let worst = 0;
      for (const m of metrics) {
        const v = features[`f_${m}`];
        if (v === undefined) continue;
        const s = metricSpec(service, m);
        const w = Math.max(s.hi - s.lo, Math.abs(s.mean) * 0.2, 0.01);
        const excess = v < s.lo ? (s.lo - v) / w : v > s.hi ? (v - s.hi) / w : 0;
        worst = Math.max(worst, excess);
      }
      worst = Math.max(worst, Math.max(0, (features.f_mem_slope_10 ?? 0) - 0.8) / 2);
      return worst;
    },
    classify(features) {
      const dev = featureDeviations(service, features);
      const z = (name: string) => {
        if (name === "mem_slope_10") return (features.f_mem_slope_10 ?? 0) / 0.5;
        return dev.find((d) => d.name === name)?.z ?? 0;
      };
      const scores = faults.map((f) => {
        const sig = SIGNATURES[f];
        const s = sig.reduce((a, { metric, dir }) => a + Math.min(4, Math.max(0, dir * z(metric))), 0) / sig.length;
        return s;
      });
      const max = Math.max(...scores);
      const exps = scores.map((s) => Math.exp(2 * (s - max)));
      const sum = exps.reduce((a, b) => a + b, 0);
      const out: Partial<Record<FaultId, number>> = {};
      faults.forEach((f, i) => (out[f] = exps[i] / sum));
      return out;
    },
  };
}

/* ---------------- trained ---------------- */

function trainedModel(iso: IForestModel & { threshold: number }, clf: LogRegModel): ServiceModel {
  return {
    threshold: iso.threshold,
    anomaly: (features) => anomalyScore(iso, toVector(features, iso.features)),
    classify(features) {
      const p = predictProba(clf, toVector(features, clf.features));
      const out: Partial<Record<FaultId, number>> = {};
      clf.classes.forEach((c, i) => {
        if ((FAULT_IDS as readonly string[]).includes(c)) out[c as FaultId] = p[i];
      });
      // renormalize over real faults ("none" class, if any, is dropped)
      const sum = Object.values(out).reduce((a, b) => a + (b ?? 0), 0) || 1;
      for (const k of Object.keys(out) as FaultId[]) out[k] = (out[k] ?? 0) / sum;
      return out;
    },
  };
}

function readJson<T>(file: string): T | null {
  try {
    const p = path.join(process.cwd(), "ml", "exports", file);
    if (!fs.existsSync(p)) return null;
    return JSON.parse(fs.readFileSync(p, "utf8")) as T;
  } catch {
    return null;
  }
}

let cached: ModelBundle | null = null;

export function loadModels(opts: { forcePlaceholder?: boolean } = {}): ModelBundle {
  if (cached && !opts.forcePlaceholder) return cached;
  const services = {} as Record<ServiceId, ServiceModel>;
  const anomaly = opts.forcePlaceholder ? null : readJson<Record<string, IForestModel & { threshold: number }>>("anomaly_model.json");
  const classifier = opts.forcePlaceholder ? null : readJson<Record<string, LogRegModel>>("fault_classifier.json");
  const card = opts.forcePlaceholder ? null : readJson<ModelCard>("model_card.json");
  let trained = !!(anomaly && classifier);
  for (const s of SERVICE_IDS) {
    if (anomaly?.[s] && classifier?.[s]) services[s] = trainedModel(anomaly[s], classifier[s]);
    else {
      trained = false;
      services[s] = placeholderModel(s);
    }
  }
  const bundle: ModelBundle = { kind: trained ? "trained" : "placeholder", card: trained ? card : null, services };
  if (!opts.forcePlaceholder) cached = bundle;
  return bundle;
}

export function placeholderBundle(): ModelBundle {
  return loadModels({ forcePlaceholder: true });
}
