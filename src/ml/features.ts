/**
 * Feature vectors per service. Used by BOTH the dataset exporter and the
 * runtime detector, so training and serving see identical numbers.
 */
import { SERVICES, metricSpec, type MetricId, type ServiceId } from "@/sim/catalog";
import type { MetricPoint } from "@/sim/types";

export const DERIVED = ["latency_slope_10", "mem_slope_10", "err_mean_5", "latency_z"] as const;

export function featureNames(service: ServiceId): string[] {
  return [...SERVICES[service].metrics.map((m) => `f_${m}`), ...DERIVED.map((d) => `f_${d}`)];
}

/**
 * Features left out of the exported dataset (so the models never see them).
 * Constant-when-healthy features (up, dependency_ok) are never split on by a
 * novelty Isolation Forest, and noisy duplicates (rps, latency_z, err_mean_5,
 * latency_slope_10) dilute the trees' chance of splitting on real symptoms.
 * Rules still use all of them. See docs/DECISIONS.md.
 */
export const MODEL_EXCLUDED = new Set([
  "f_up",
  "f_dependency_ok",
  "f_rps",
  "f_latency_slope_10",
  "f_err_mean_5",
  "f_latency_z",
]);

/** Union of all model feature names (CSV header order). */
export function allFeatureNames(): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of Object.keys(SERVICES) as ServiceId[]) {
    for (const f of featureNames(s)) {
      if (!seen.has(f) && !MODEL_EXCLUDED.has(f)) {
        seen.add(f);
        out.push(f);
      }
    }
  }
  return out;
}

function slope(values: number[]): number {
  const n = values.length;
  if (n < 2) return 0;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) {
    sx += i;
    sy += values[i];
    sxx += i * i;
    sxy += i * values[i];
  }
  const den = n * sxx - sx * sx;
  return den === 0 ? 0 : (n * sxy - sx * sy) / den;
}

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

/** Features as a name → value map, computed from the service's history (latest point last). */
export function computeFeatures(service: ServiceId, history: MetricPoint[]): Record<string, number> {
  const out: Record<string, number> = {};
  const last = history[history.length - 1];
  if (!last) return out;
  for (const m of SERVICES[service].metrics) {
    out[`f_${m}`] = r6(last[m] ?? metricSpec(service, m).mean);
  }
  const w10 = history.slice(-10);
  const w5 = history.slice(-5);
  const get = (p: MetricPoint, m: MetricId) => p[m] ?? 0;
  out.f_latency_slope_10 = r6(slope(w10.map((p) => get(p, "latency_p95_ms"))));
  out.f_mem_slope_10 = r6(slope(w10.map((p) => get(p, "mem_pct"))));
  out.f_err_mean_5 = r6(w5.reduce((a, p) => a + get(p, "error_rate"), 0) / Math.max(1, w5.length));
  const ls = metricSpec(service, "latency_p95_ms");
  out.f_latency_z = r6((get(last, "latency_p95_ms") - ls.mean) / ls.sd);
  return out;
}

export function toVector(features: Record<string, number>, names: string[]): number[] {
  return names.map((n) => features[n] ?? 0);
}

/** |z| of each feature vs its healthy baseline, for evidence ranking. */
export function featureDeviations(service: ServiceId, features: Record<string, number>) {
  const out: { name: string; value: number; z: number }[] = [];
  for (const m of SERVICES[service].metrics) {
    const spec = metricSpec(service, m);
    const v = features[`f_${m}`];
    if (v === undefined) continue;
    const sd = spec.sd > 0 ? spec.sd : Math.max(0.05, (spec.hi - spec.lo) / 4 || 0.1);
    out.push({ name: m, value: v, z: (v - spec.mean) / sd });
  }
  return out.sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
}
