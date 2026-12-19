import type { ServiceDetection, ServiceObservation, VerificationProbe } from "./types";

/**
 * Is the service unhealthy *right now*? Uses the health check, the rules and
 * the current metric ranges, not the trend features: after a fix, slope
 * features stay extreme for ~10 ticks even though the service is fine.
 */
export function currentlyUnhealthy(obs: ServiceObservation, det: ServiceDetection): boolean {
  return obs.status === "down" || obs.status === "degraded" || obs.status === "recovering" || det.rules.length > 0;
}

/** One verification probe. */
export function probe(tick: number, obs: ServiceObservation, det: ServiceDetection): VerificationProbe {
  const checks: string[] = [];
  checks.push(obs.status === "down" ? "health check failing" : "health check ok");
  checks.push(obs.status === "degraded" ? "metrics outside normal range" : "metrics in range");
  checks.push(det.rules.length ? `rules: ${det.rules.map((r) => r.id).join(", ")}` : "no rules fired");
  checks.push(`anomaly ${det.anomaly.toFixed(2)} (threshold ${det.threshold.toFixed(2)}, trend features)`);
  return { tick, healthy: !currentlyUnhealthy(obs, det), checks };
}
