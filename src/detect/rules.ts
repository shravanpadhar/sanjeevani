import { metricSpec, type FaultId, type MetricId, type ServiceId } from "@/sim/catalog";
import type { MetricPoint } from "@/sim/types";
import type { RuleHit } from "@/agent/types";

type Rule = {
  id: string;
  label: string;
  faults: FaultId[];
  test: (ctx: RuleCtx) => string | null;
};

type RuleCtx = {
  service: ServiceId;
  last: MetricPoint;
  history: MetricPoint[];
  features: Record<string, number>;
};

const has = (p: MetricPoint, m: MetricId) => p[m] !== undefined;
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

export const RULES: Rule[] = [
  {
    id: "service_down",
    label: "Service down",
    faults: ["crash"],
    test: ({ last }) => (last.up === 0 ? "health check failing (up=0)" : null),
  },
  {
    id: "high_error_rate",
    label: "Error rate > 25%",
    faults: ["crash", "provider_rate_limit", "dependency_loss"],
    test: ({ last }) => ((last.error_rate ?? 0) > 0.25 ? `error_rate ${pct(last.error_rate ?? 0)}` : null),
  },
  {
    id: "memory_pressure",
    label: "Memory > 90% and rising",
    faults: ["memory_leak"],
    test: ({ last, features }) =>
      (last.mem_pct ?? 0) > 90 && (features.f_mem_slope_10 ?? 0) > 0 ? `mem ${last.mem_pct?.toFixed(1)}% rising` : null,
  },
  {
    id: "cpu_saturated",
    label: "CPU > 92% for 3 ticks",
    faults: ["cpu_saturation"],
    test: ({ history }) => {
      const w = history.slice(-3);
      return w.length === 3 && w.every((p) => (p.cpu_pct ?? 0) > 92) ? `cpu ${w[2].cpu_pct?.toFixed(1)}% for 3 ticks` : null;
    },
  },
  {
    id: "latency_3x",
    label: "p95 > 3× baseline",
    faults: ["latency_spike", "memory_leak", "cpu_saturation"],
    test: ({ service, last }) => {
      const base = metricSpec(service, "latency_p95_ms").mean;
      const v = last.latency_p95_ms ?? 0;
      return v > 3 * base ? `p95 ${Math.round(v)} ms vs baseline ${base} ms` : null;
    },
  },
  {
    id: "dependency_down",
    label: "Dependency unreachable",
    faults: ["dependency_loss"],
    test: ({ last }) => (last.dependency_ok === 0 && last.up !== 0 ? "dependency_ok=0" : null),
  },
  {
    id: "job_failures",
    label: "Job fail rate > 30%",
    faults: ["failing_jobs"],
    test: ({ last }) => (has(last, "job_fail_rate") && (last.job_fail_rate ?? 0) > 0.3 ? `job_fail_rate ${pct(last.job_fail_rate ?? 0)}` : null),
  },
  {
    id: "stale_features",
    label: "Freshness > 30 min",
    faults: ["stale_features"],
    test: ({ last }) => (has(last, "freshness_min") && (last.freshness_min ?? 0) > 30 ? `freshness ${last.freshness_min?.toFixed(0)} min` : null),
  },
  {
    id: "drift_psi",
    label: "Drift PSI > 0.25",
    faults: ["data_drift"],
    test: ({ last }) => (has(last, "drift_psi") && (last.drift_psi ?? 0) > 0.25 ? `drift_psi ${last.drift_psi?.toFixed(2)}` : null),
  },
  {
    id: "rate_limited",
    label: "429s > 20%",
    faults: ["provider_rate_limit"],
    test: ({ last }) =>
      has(last, "rate_limited_pct") && (last.rate_limited_pct ?? 0) > 0.2 ? `429 rate ${pct(last.rate_limited_pct ?? 0)}` : null,
  },
  {
    id: "cost_spike",
    label: "Cost > 2× baseline",
    faults: ["cost_spike"],
    test: ({ service, last }) => {
      if (!has(last, "cost_per_min")) return null;
      const base = metricSpec(service, "cost_per_min").mean;
      return (last.cost_per_min ?? 0) > 2 * base ? `cost ${last.cost_per_min?.toFixed(2)}/min vs ${base}` : null;
    },
  },
];

export function evaluateRules(
  service: ServiceId,
  history: MetricPoint[],
  features: Record<string, number>,
): RuleHit[] {
  const last = history[history.length - 1];
  if (!last) return [];
  const hits: RuleHit[] = [];
  for (const r of RULES) {
    const detail = r.test({ service, last, history, features });
    if (detail) hits.push({ id: r.id, label: r.label, detail, faults: r.faults });
  }
  return hits;
}
