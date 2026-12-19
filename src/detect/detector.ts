import { SERVICE_IDS, type ServiceId } from "@/sim/catalog";
import type { DetectorMemory } from "@/sim/types";
import type { Observation, ServiceDetection } from "@/agent/types";
import { computeFeatures } from "@/ml/features";
import type { ModelBundle } from "@/ml/models";
import { evaluateRules } from "./rules";

export type DetectorConfig = {
  useRules: boolean;
  useAnomaly: boolean;
  debounce: number;
};

export const DEFAULT_DETECTOR: DetectorConfig = { useRules: true, useAnomaly: true, debounce: 2 };

/** Score one service without touching memory. */
export function scoreService(
  obs: Observation,
  service: ServiceId,
  models: ModelBundle,
  cfg: DetectorConfig = DEFAULT_DETECTOR,
) {
  const history = obs.services[service].history;
  const features = computeFeatures(service, history);
  const rules = cfg.useRules ? evaluateRules(service, history, features) : [];
  const model = models.services[service];
  const anomaly = history.length > 0 ? model.anomaly(features) : 0;
  // An anomaly-only flag must be corroborated by the health check: at least one
  // metric outside its normal range (status degraded/down). The novelty
  // Isolation Forest alone flags ~1% of healthy ticks (see docs/DECISIONS.md).
  const status = obs.services[service].status;
  const corroborated = status === "degraded" || status === "down";
  const anomalous = cfg.useAnomaly && anomaly > model.threshold && corroborated;
  return { features, rules, anomaly, threshold: model.threshold, raw: rules.length > 0 || anomalous };
}

/**
 * Run detection for every service. A signal needs the raw flag (any rule OR
 * anomaly) on `debounce` consecutive ticks.
 */
export function detect(
  obs: Observation,
  memory: DetectorMemory,
  models: ModelBundle,
  cfg: DetectorConfig = DEFAULT_DETECTOR,
): Record<ServiceId, ServiceDetection> {
  const out = {} as Record<ServiceId, ServiceDetection>;
  for (const s of SERVICE_IDS) {
    const r = scoreService(obs, s, models, cfg);
    const streak = r.raw ? (memory.streak[s] ?? 0) + 1 : 0;
    memory.streak[s] = streak;
    out[s] = {
      serviceId: s,
      rules: r.rules,
      anomaly: Math.round(r.anomaly * 1e4) / 1e4,
      threshold: r.threshold,
      raw: r.raw,
      streak,
      signal: streak >= cfg.debounce,
      features: r.features,
    };
  }
  return out;
}
