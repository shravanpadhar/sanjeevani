/**
 * Single source of truth for services, metrics, faults and actions.
 * Every other module reads from here; nothing hard-codes a service, fault or action.
 */

export const SERVICE_IDS = ["inference-api", "llm-gateway", "feature-pipeline"] as const;
export type ServiceId = (typeof SERVICE_IDS)[number];

export const FAULT_IDS = [
  "crash",
  "memory_leak",
  "cpu_saturation",
  "latency_spike",
  "bad_deploy",
  "data_drift",
  "provider_rate_limit",
  "cost_spike",
  "dependency_loss",
  "failing_jobs",
  "stale_features",
] as const;
export type FaultId = (typeof FAULT_IDS)[number];

export const ACTION_IDS = [
  "restart_service",
  "rollback_model",
  "clear_cache",
  "scale_out",
  "throttle_traffic",
  "reconnect_dependency",
  "failover_provider",
  "rerun_job",
  "trigger_retrain",
] as const;
export type ActionId = (typeof ACTION_IDS)[number];

export type Risk = "low" | "medium" | "high";

export const COMMON_METRICS = [
  "up",
  "latency_p95_ms",
  "error_rate",
  "cpu_pct",
  "mem_pct",
  "rps",
  "dependency_ok",
] as const;

export const EXTRA_METRICS = {
  "inference-api": ["drift_psi", "accuracy_proxy"],
  "llm-gateway": ["rate_limited_pct", "cost_per_min", "cache_hit_rate", "grounding_score"],
  "feature-pipeline": ["freshness_min", "job_fail_rate", "queue_depth"],
} as const satisfies Record<ServiceId, readonly string[]>;

export type MetricId =
  | (typeof COMMON_METRICS)[number]
  | (typeof EXTRA_METRICS)[ServiceId][number];

export type MetricSpec = {
  /** Healthy mean. */
  mean: number;
  /** Std-dev of the healthy AR(1) noise. */
  sd: number;
  /** Normal range (inclusive). Healthy values are clamped inside it. */
  lo: number;
  hi: number;
  unit: string;
  label: string;
};

const common = (
  latency: [number, number, number, number],
  err: [number, number],
  cpu: [number, number, number, number],
  mem: [number, number, number, number],
  rps: [number, number, number, number],
): Record<(typeof COMMON_METRICS)[number], MetricSpec> => ({
  up: { mean: 1, sd: 0, lo: 1, hi: 1, unit: "", label: "Up" },
  latency_p95_ms: { mean: latency[0], sd: latency[1], lo: latency[2], hi: latency[3], unit: "ms", label: "Latency p95" },
  error_rate: { mean: err[0], sd: err[1], lo: 0, hi: err[0] * 2, unit: "%", label: "Error rate" },
  cpu_pct: { mean: cpu[0], sd: cpu[1], lo: cpu[2], hi: cpu[3], unit: "%", label: "CPU" },
  mem_pct: { mean: mem[0], sd: mem[1], lo: mem[2], hi: mem[3], unit: "%", label: "Memory" },
  rps: { mean: rps[0], sd: rps[1], lo: rps[2], hi: rps[3], unit: "req/s", label: "Requests/s" },
  dependency_ok: { mean: 1, sd: 0, lo: 1, hi: 1, unit: "", label: "Dependency OK" },
});

export type ServiceDef = {
  id: ServiceId;
  name: string;
  description: string;
  metrics: MetricId[];
  /** Metric shown as the "key ML metric" chart on the dashboard. */
  keyMetric: MetricId;
  spec: Partial<Record<MetricId, MetricSpec>>;
};

export const SERVICES: Record<ServiceId, ServiceDef> = {
  "inference-api": {
    id: "inference-api",
    name: "Inference API",
    description: "fraud model v3 serving",
    metrics: [...COMMON_METRICS, ...EXTRA_METRICS["inference-api"]],
    keyMetric: "accuracy_proxy",
    spec: {
      ...common([110, 8, 80, 140], [0.005, 0.0015], [45, 3.5, 30, 65], [48, 1.5, 35, 62], [200, 7, 160, 240]),
      drift_psi: { mean: 0.05, sd: 0.01, lo: 0, hi: 0.1, unit: "", label: "Drift PSI" },
      accuracy_proxy: { mean: 0.935, sd: 0.003, lo: 0.92, hi: 0.95, unit: "", label: "Accuracy proxy" },
    },
  },
  "llm-gateway": {
    id: "llm-gateway",
    name: "LLM Gateway",
    description: "RAG chatbot gateway",
    metrics: [...COMMON_METRICS, ...EXTRA_METRICS["llm-gateway"]],
    keyMetric: "rate_limited_pct",
    spec: {
      ...common([900, 55, 600, 1200], [0.006, 0.0018], [35, 3.5, 20, 55], [50, 1.5, 35, 62], [50, 2.5, 38, 62]),
      rate_limited_pct: { mean: 0.008, sd: 0.0025, lo: 0, hi: 0.02, unit: "%", label: "429 rate" },
      cost_per_min: { mean: 1.0, sd: 0.04, lo: 0.8, hi: 1.2, unit: "units", label: "Cost/min" },
      cache_hit_rate: { mean: 0.62, sd: 0.015, lo: 0.55, hi: 0.7, unit: "%", label: "Cache hit" },
      grounding_score: { mean: 0.89, sd: 0.01, lo: 0.84, hi: 0.95, unit: "", label: "Grounding" },
    },
  },
  "feature-pipeline": {
    id: "feature-pipeline",
    name: "Feature Pipeline",
    description: "hourly feature job",
    metrics: [...COMMON_METRICS, ...EXTRA_METRICS["feature-pipeline"]],
    keyMetric: "freshness_min",
    spec: {
      ...common([300, 22, 200, 400], [0.004, 0.0012], [40, 3.5, 25, 60], [42, 1.5, 30, 55], [20, 1.2, 15, 25]),
      freshness_min: { mean: 7, sd: 0.6, lo: 0, hi: 15, unit: "min", label: "Freshness" },
      job_fail_rate: { mean: 0.015, sd: 0.006, lo: 0, hi: 0.05, unit: "%", label: "Job fail rate" },
      queue_depth: { mean: 25, sd: 4, lo: 5, hi: 50, unit: "", label: "Queue depth" },
    },
  },
};

export function metricSpec(service: ServiceId, metric: MetricId): MetricSpec {
  const s = SERVICES[service].spec[metric];
  if (!s) throw new Error(`Metric ${metric} not defined for ${service}`);
  return s;
}

export type FaultDef = {
  id: FaultId;
  label: string;
  description: string;
  services: ServiceId[];
  correct: ActionId;
  partial?: ActionId;
  symptoms: string;
};

export const FAULTS: Record<FaultId, FaultDef> = {
  crash: {
    id: "crash",
    label: "Crash",
    description: "The process dies: health check fails and every request errors.",
    services: ["inference-api", "llm-gateway", "feature-pipeline"],
    correct: "restart_service",
    symptoms: "up=0, error rate 100%",
  },
  memory_leak: {
    id: "memory_leak",
    label: "Memory leak",
    description: "Memory climbs every tick until latency suffers and requests fail.",
    services: ["inference-api"],
    correct: "restart_service",
    partial: "clear_cache",
    symptoms: "memory rising steadily, latency rising",
  },
  cpu_saturation: {
    id: "cpu_saturation",
    label: "CPU saturation",
    description: "A load surge pins the CPU above 92% and doubles latency.",
    services: ["inference-api", "feature-pipeline"],
    correct: "throttle_traffic",
    partial: "scale_out",
    symptoms: "cpu > 92%, latency x2",
  },
  latency_spike: {
    id: "latency_spike",
    label: "Latency spike",
    description: "p95 latency jumps 3-5x while traffic stays normal.",
    services: ["inference-api", "llm-gateway"],
    correct: "scale_out",
    partial: "clear_cache",
    symptoms: "p95 x3-5, rps normal",
  },
  bad_deploy: {
    id: "bad_deploy",
    label: "Bad model deploy",
    description: "A new model version ships with a bug: errors rise and accuracy drops.",
    services: ["inference-api"],
    correct: "rollback_model",
    partial: "restart_service",
    symptoms: "version bump, error 8-20%, accuracy -0.15",
  },
  data_drift: {
    id: "data_drift",
    label: "Data drift",
    description: "Input distribution shifts (PSI 0.25 → 0.6) and accuracy slowly decays.",
    services: ["inference-api"],
    correct: "trigger_retrain",
    partial: "rollback_model",
    symptoms: "drift PSI > 0.25, accuracy falling",
  },
  provider_rate_limit: {
    id: "provider_rate_limit",
    label: "Provider rate limit",
    description: "The upstream LLM provider returns 429s for 30-70% of calls.",
    services: ["llm-gateway"],
    correct: "failover_provider",
    partial: "throttle_traffic",
    symptoms: "429s 30-70%, errors up",
  },
  cost_spike: {
    id: "cost_spike",
    label: "Cost spike",
    description: "The semantic cache stops hitting and token spend triples.",
    services: ["llm-gateway"],
    correct: "clear_cache",
    partial: "throttle_traffic",
    symptoms: "cache hit → 0.05, cost x3",
  },
  dependency_loss: {
    id: "dependency_loss",
    label: "Dependency loss",
    description: "The vector DB / feature store connection drops.",
    services: ["llm-gateway", "feature-pipeline"],
    correct: "reconnect_dependency",
    partial: "restart_service",
    symptoms: "dependency_ok=0, errors up",
  },
  failing_jobs: {
    id: "failing_jobs",
    label: "Failing jobs",
    description: "30-80% of feature jobs fail and the queue backs up.",
    services: ["feature-pipeline"],
    correct: "rerun_job",
    symptoms: "job fail rate 30-80%",
  },
  stale_features: {
    id: "stale_features",
    label: "Stale features",
    description: "The hourly job silently stops; feature freshness grows every tick.",
    services: ["feature-pipeline"],
    correct: "rerun_job",
    symptoms: "freshness rising",
  },
};

export type ActionDef = {
  id: ActionId;
  label: string;
  risk: Risk;
  /** Ticks between execution and the effect landing. */
  durationTicks: number;
  description: string;
  cost: string;
  services: ServiceId[];
};

const ALL: ServiceId[] = [...SERVICE_IDS];

export const ACTIONS: Record<ActionId, ActionDef> = {
  restart_service: {
    id: "restart_service",
    label: "Restart service",
    risk: "low",
    durationTicks: 1,
    description: "Restart the service process.",
    cost: "1 tick of downtime",
    services: ALL,
  },
  rollback_model: {
    id: "rollback_model",
    label: "Roll back model",
    risk: "medium",
    durationTicks: 2,
    description: "Redeploy the previous model version.",
    cost: "2 ticks to redeploy",
    services: ["inference-api"],
  },
  clear_cache: {
    id: "clear_cache",
    label: "Clear / rebuild cache",
    risk: "low",
    durationTicks: 1,
    description: "Flush and rebuild caches.",
    cost: "1 tick of cold cache",
    services: ALL,
  },
  scale_out: {
    id: "scale_out",
    label: "Scale out",
    risk: "low",
    durationTicks: 2,
    description: "Add one replica.",
    cost: "extra replica",
    services: ALL,
  },
  throttle_traffic: {
    id: "throttle_traffic",
    label: "Throttle traffic",
    risk: "low",
    durationTicks: 1,
    description: "Shed 40% of traffic for a short window.",
    cost: "rps −40% for 3 ticks",
    services: ALL,
  },
  reconnect_dependency: {
    id: "reconnect_dependency",
    label: "Reconnect dependency",
    risk: "low",
    durationTicks: 1,
    description: "Re-establish the downstream connection pool.",
    cost: "none",
    services: ["llm-gateway", "feature-pipeline"],
  },
  failover_provider: {
    id: "failover_provider",
    label: "Fail over provider",
    risk: "medium",
    durationTicks: 2,
    description: "Route LLM calls to the backup provider.",
    cost: "backup is ~8% slower",
    services: ["llm-gateway"],
  },
  rerun_job: {
    id: "rerun_job",
    label: "Rerun / backfill job",
    risk: "low",
    durationTicks: 2,
    description: "Rerun the failed feature job and backfill.",
    cost: "2 ticks",
    services: ["feature-pipeline"],
  },
  trigger_retrain: {
    id: "trigger_retrain",
    label: "Trigger retrain",
    risk: "high",
    durationTicks: 8,
    description: "Retrain the model on recent data and deploy it.",
    cost: "8 ticks",
    services: ["inference-api"],
  },
};

export function faultsForService(service: ServiceId): FaultId[] {
  return FAULT_IDS.filter((f) => FAULTS[f].services.includes(service));
}

export function actionsForService(service: ServiceId): ActionId[] {
  return ACTION_IDS.filter((a) => ACTIONS[a].services.includes(service));
}

export function isValidCombo(service: ServiceId, fault: FaultId): boolean {
  return FAULTS[fault].services.includes(service);
}

/** 1 tick = 5 simulated seconds. */
export const TICK_SECONDS = 5;
export const HISTORY_LEN = 120;
export const LOG_LEN = 200;
