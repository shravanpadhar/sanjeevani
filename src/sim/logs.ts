import type { FaultId, ServiceId, ActionId } from "./catalog";
import type { LogLine } from "./types";
import { pick, type RngState } from "./rng";

const HEALTHY: Record<ServiceId, string[]> = {
  "inference-api": [
    "POST /v1/score 200 batch=64",
    "model fraud-v3 warm, p95 within SLO",
    "GC pause 4ms",
    "feature lookup ok (hit ratio 0.97)",
  ],
  "llm-gateway": [
    "POST /chat 200 tokens_in=812 tokens_out=214",
    "retrieval top_k=5 from vector-db ok",
    "semantic cache hit",
    "provider=primary latency ok",
  ],
  "feature-pipeline": [
    "job features_hourly partition ok",
    "wrote 12,480 rows to feature store",
    "queue drained",
    "schema check passed",
  ],
};

const FAULT_LINES: Record<FaultId, { level: LogLine["level"]; msgs: string[] }> = {
  crash: { level: "error", msgs: ["process exited with code 137", "health check failed: connection refused", "liveness probe failed"] },
  memory_leak: { level: "warn", msgs: ["heap usage growing, GC unable to reclaim", "RSS above soft limit", "allocation rate high in tensor cache"] },
  cpu_saturation: { level: "warn", msgs: ["worker pool saturated, requests queued", "CPU throttling detected", "event loop lag 340ms"] },
  latency_spike: { level: "warn", msgs: ["slow request p95 exceeded SLO", "upstream response slow", "request timeout budget nearly exhausted"] },
  bad_deploy: { level: "error", msgs: ["ValueError: feature shape mismatch (expected 42, got 41)", "prediction returned NaN for 3% of batch", "schema validation failed on model output"] },
  data_drift: { level: "warn", msgs: ["input distribution shift detected on amount_log", "PSI alert on merchant_category", "score distribution skew vs training"] },
  provider_rate_limit: { level: "error", msgs: ["upstream 429 Too Many Requests (retry-after: 20)", "provider rate limit exceeded", "retry budget exhausted for provider=primary"] },
  cost_spike: { level: "warn", msgs: ["semantic cache miss storm", "token spend above budget pace", "cache index empty after eviction"] },
  dependency_loss: { level: "error", msgs: ["connection to downstream store refused", "ECONNRESET from dependency", "pool exhausted: 0/20 connections healthy"] },
  failing_jobs: { level: "error", msgs: ["job features_hourly failed: OOM in partition 7", "task retry 3/3 failed", "partition write aborted"] },
  stale_features: { level: "warn", msgs: ["no successful run for partition, scheduler idle", "feature freshness SLO at risk", "upstream trigger missing"] },
};

const ACTION_LINES: Record<ActionId, string> = {
  restart_service: "service restart requested by sanjeevani-agent",
  rollback_model: "rolling back model to previous version",
  clear_cache: "cache flush + rebuild started",
  scale_out: "scaling out: replicas +1",
  throttle_traffic: "admission control: shedding 40% traffic",
  reconnect_dependency: "re-establishing dependency connection pool",
  failover_provider: "failing over LLM provider: primary -> backup",
  rerun_job: "rerun + backfill of failed partitions started",
  trigger_retrain: "retrain pipeline triggered on last 7 days of data",
};

export function healthyLine(r: RngState, t: number, service: ServiceId): LogLine {
  return { t, service, level: "info", msg: pick(r, HEALTHY[service]) };
}

export function faultLine(r: RngState, t: number, service: ServiceId, fault: FaultId): LogLine {
  const f = FAULT_LINES[fault];
  return { t, service, level: f.level, msg: pick(r, f.msgs) };
}

export function actionLine(t: number, service: ServiceId, action: ActionId): LogLine {
  return { t, service, level: "info", msg: ACTION_LINES[action] };
}
