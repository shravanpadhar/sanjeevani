import { TICK_SECONDS, type MetricId } from "@/sim/catalog";

export const ticksToSeconds = (t: number) => t * TICK_SECONDS;

export function fmtSeconds(s: number | null | undefined): string {
  if (s === null || s === undefined || Number.isNaN(s)) return "–";
  if (s < 60) return `${Math.round(s)} s`;
  const m = Math.floor(s / 60);
  return `${m} m ${Math.round(s % 60)} s`;
}

export function fmtPct(x: number | null | undefined, digits = 0): string {
  if (x === null || x === undefined || Number.isNaN(x)) return "–";
  return `${(x * 100).toFixed(digits)}%`;
}

const FRACTION_METRICS = new Set<string>(["error_rate", "rate_limited_pct", "cache_hit_rate", "job_fail_rate"]);

export function fmtMetric(metric: MetricId | string, v: number | undefined): string {
  if (v === undefined || v === null) return "–";
  if (FRACTION_METRICS.has(metric)) return `${(v * 100).toFixed(1)}%`;
  if (metric === "cpu_pct" || metric === "mem_pct") return `${v.toFixed(0)}%`;
  if (metric === "latency_p95_ms") return `${Math.round(v)} ms`;
  if (metric === "freshness_min") return `${v.toFixed(0)} min`;
  if (Math.abs(v) >= 100) return v.toFixed(0);
  if (Math.abs(v) >= 1) return v.toFixed(2);
  return v.toFixed(3);
}

export function cn(...xs: (string | false | null | undefined)[]) {
  return xs.filter(Boolean).join(" ");
}
