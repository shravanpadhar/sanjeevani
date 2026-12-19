import {
  ACTIONS,
  FAULTS,
  HISTORY_LEN,
  LOG_LEN,
  SERVICES,
  SERVICE_IDS,
  isValidCombo,
  metricSpec,
  type ActionId,
  type FaultId,
  type MetricId,
  type ServiceId,
} from "./catalog";
import { chance, createRng, gauss, int, next, pick, uniform, type RngState } from "./rng";
import { actionLine, faultLine, healthyLine } from "./logs";
import type {
  ActiveFault,
  LogLine,
  MetricPoint,
  ServiceState,
  ServiceStatus,
  WorldState,
} from "./types";

export const BASE_REPLICAS = 2;
const BASE_VERSION = "v3.1";
const NOISE_BLIP_P = 0.02;

/* ------------------------------------------------------------------ */
/* Creation                                                            */
/* ------------------------------------------------------------------ */

function newService(id: ServiceId): ServiceState {
  return {
    status: "healthy",
    modelVersion: id === "inference-api" ? BASE_VERSION : undefined,
    provider: id === "llm-gateway" ? "primary" : undefined,
    replicas: BASE_REPLICAS,
    cache: { warm: true },
    cooldowns: {},
    changes: [],
  };
}

export type CreateOptions = { noise?: boolean; warmupTicks?: number };

export function createWorldState(seed: number, opts: CreateOptions = {}): WorldState {
  const services = {} as WorldState["services"];
  const history = {} as WorldState["history"];
  const ar = {} as WorldState["ar"];
  const blips = {} as WorldState["blips"];
  const mods = {} as WorldState["mods"];
  for (const id of SERVICE_IDS) {
    services[id] = newService(id);
    history[id] = [];
    ar[id] = {};
    blips[id] = null;
    mods[id] = { throttleUntil: -1, scaleUntil: -1, coldCacheUntil: -1 };
  }
  const state: WorldState = {
    tick: 0,
    seed,
    rng: createRng(seed),
    services,
    history,
    logs: [],
    truth: { activeFaults: [], faultLog: [] },
    pendingEffects: [],
    breaker: {},
    ar,
    blips,
    mods,
    detector: { streak: {}, cpuHigh: {} },
    scheduled: [],
    noise: opts.noise ?? true,
    idCounter: 0,
  };
  // Fill a short warm-up window so charts and slope features have data.
  const warm = opts.warmupTicks ?? 12;
  for (let i = 0; i < warm; i++) step(state);
  return state;
}

function nextId(state: WorldState, prefix: string): string {
  state.idCounter += 1;
  return `${prefix}${state.idCounter}`;
}

/* ------------------------------------------------------------------ */
/* Faults                                                              */
/* ------------------------------------------------------------------ */

export type InjectResult = { ok: true; faultId: string } | { ok: false; reason: string };

export function injectFault(
  state: WorldState,
  serviceId: ServiceId,
  fault: FaultId,
  opts: { severity?: number; rampTicks?: number } = {},
): InjectResult {
  if (!isValidCombo(serviceId, fault)) {
    return { ok: false, reason: `${fault} cannot happen on ${serviceId}` };
  }
  if (state.truth.activeFaults.some((f) => f.serviceId === serviceId)) {
    return { ok: false, reason: `${serviceId} already has an active fault` };
  }
  const r = state.rng;
  const af: ActiveFault = {
    id: nextId(state, "f"),
    fault,
    serviceId,
    startTick: state.tick + 1,
    rampTicks: fault === "crash" ? 1 : opts.rampTicks ?? int(r, 2, 4),
    severity: opts.severity ?? uniform(r, 0.7, 1),
    acc: 0,
  };
  state.truth.activeFaults.push(af);
  state.truth.faultLog.push({ fault, serviceId, startTick: af.startTick, endTick: null });
  if (state.truth.faultLog.length > 100) state.truth.faultLog.splice(0, state.truth.faultLog.length - 100);

  if (fault === "bad_deploy") {
    const svc = state.services[serviceId];
    const prev = svc.modelVersion ?? BASE_VERSION;
    svc.previousModelVersion = prev;
    svc.modelVersion = bumpVersion(prev);
    pushChange(svc, state.tick, `model_version ${prev} -> ${svc.modelVersion}`);
  }
  return { ok: true, faultId: af.id };
}

function bumpVersion(v: string): string {
  const m = /^v(\d+)\.(\d+)/.exec(v);
  if (!m) return "v3.2";
  return `v${m[1]}.${Number(m[2]) + 1}`;
}

function pushChange(svc: ServiceState, t: number, what: string) {
  svc.changes.push({ t, what });
  if (svc.changes.length > 10) svc.changes.splice(0, svc.changes.length - 10);
}

function endFault(state: WorldState, af: ActiveFault, endedBy: ActionId | "chaos_clear" | "human") {
  state.truth.activeFaults = state.truth.activeFaults.filter((f) => f.id !== af.id);
  for (let i = state.truth.faultLog.length - 1; i >= 0; i--) {
    const e = state.truth.faultLog[i];
    if (e.serviceId === af.serviceId && e.fault === af.fault && e.endTick === null) {
      e.endTick = state.tick;
      e.endedBy = endedBy;
      break;
    }
  }
}

/** Remove every fault (the "Clear all faults" cheat button). */
export function clearFaults(state: WorldState, serviceId?: ServiceId) {
  for (const af of [...state.truth.activeFaults]) {
    if (!serviceId || af.serviceId === serviceId) endFault(state, af, serviceId ? "human" : "chaos_clear");
  }
  state.scheduled = serviceId ? state.scheduled.filter((s) => s.serviceId !== serviceId) : [];
  if (!serviceId || serviceId === "inference-api") {
    const svc = state.services["inference-api"];
    if (svc.previousModelVersion && svc.modelVersion !== svc.previousModelVersion) {
      pushChange(svc, state.tick, `model_version ${svc.modelVersion} -> ${svc.previousModelVersion}`);
      svc.modelVersion = svc.previousModelVersion;
    }
  }
}

export function scheduleFault(state: WorldState, delayTicks: number, serviceId: ServiceId, fault: FaultId) {
  state.scheduled.push({ atTick: state.tick + delayTicks, serviceId, fault });
}

/* ------------------------------------------------------------------ */
/* Actions (the actuator)                                              */
/* ------------------------------------------------------------------ */

export type ApplyResult = { ok: true; landTick: number } | { ok: false; reason: string };

export function applyAction(state: WorldState, serviceId: ServiceId, action: ActionId): ApplyResult {
  const def = ACTIONS[action];
  if (!def.services.includes(serviceId)) return { ok: false, reason: `${action} not available on ${serviceId}` };
  if (state.pendingEffects.some((p) => p.serviceId === serviceId)) {
    return { ok: false, reason: `${serviceId} already has an action in flight` };
  }
  const landTick = state.tick + def.durationTicks;
  state.pendingEffects.push({ id: nextId(state, "e"), serviceId, action, startTick: state.tick, landTick });
  state.logs.push(actionLine(state.tick, serviceId, action));
  trimLogs(state);
  state.services[serviceId].status = "recovering";
  return { ok: true, landTick };
}

function landEffect(state: WorldState, serviceId: ServiceId, action: ActionId) {
  const svc = state.services[serviceId];
  const mods = state.mods[serviceId];
  const t = state.tick;
  const af = state.truth.activeFaults.find((f) => f.serviceId === serviceId);

  // Generic side effects (costs) of each action.
  switch (action) {
    case "throttle_traffic":
      mods.throttleUntil = t + 3;
      break;
    case "scale_out":
      svc.replicas = BASE_REPLICAS + 1;
      mods.scaleUntil = t + 20;
      break;
    case "clear_cache":
      mods.coldCacheUntil = t + 1;
      svc.cache.warm = false;
      break;
    case "rollback_model":
      if (svc.previousModelVersion && svc.modelVersion !== svc.previousModelVersion) {
        pushChange(svc, t, `model_version ${svc.modelVersion} -> ${svc.previousModelVersion} (rollback)`);
        svc.modelVersion = svc.previousModelVersion;
      }
      break;
    case "failover_provider":
      if (svc.provider !== "backup") pushChange(svc, t, "provider primary -> backup");
      svc.provider = "backup";
      break;
    case "trigger_retrain":
      if (svc.modelVersion) {
        const nv = `${svc.modelVersion.split("-")[0]}-r${t}`;
        pushChange(svc, t, `model_version ${svc.modelVersion} -> ${nv} (retrained)`);
        svc.previousModelVersion = svc.modelVersion;
        svc.modelVersion = nv;
      }
      break;
    default:
      break;
  }

  if (!af) return;
  const def = FAULTS[af.fault];
  if (def.correct === action) {
    endFault(state, af, action);
    return;
  }
  if (def.partial !== action) return; // wrong action: only its cost

  // Partial fixes: help for a while, then the fault relapses.
  switch (af.fault) {
    case "memory_leak":
      af.acc = Math.max(0, af.acc - 15);
      break;
    case "cpu_saturation":
      af.suppressedUntil = t + 10;
      af.suppressKind = "all";
      break;
    case "latency_spike":
      af.suppressedUntil = t + 6;
      af.suppressKind = "all";
      break;
    case "bad_deploy":
      af.suppressedUntil = t + 6;
      af.suppressKind = "errors";
      break;
    case "provider_rate_limit":
    case "cost_spike":
      // throttle halves the symptom while throttling is active (handled in step)
      break;
    case "dependency_loss":
      if (chance(state.rng, 0.5)) endFault(state, af, action);
      break;
    default:
      break;
  }
}

/** A human fixed it by hand (escalated incident marked resolved). */
export function humanFix(state: WorldState, serviceId: ServiceId) {
  clearFaults(state, serviceId);
}

/* ------------------------------------------------------------------ */
/* Step                                                                */
/* ------------------------------------------------------------------ */

function trimLogs(state: WorldState) {
  if (state.logs.length > LOG_LEN) state.logs.splice(0, state.logs.length - LOG_LEN);
}

function clamp(x: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, x));
}

function healthyValue(state: WorldState, service: ServiceId, metric: MetricId): number {
  const spec = metricSpec(service, metric);
  if (spec.sd === 0) return spec.mean;
  const ar = state.ar[service];
  const prev = ar[metric] ?? 0;
  const dev = 0.5 * prev + 0.85 * spec.sd * gauss(state.rng);
  ar[metric] = dev;
  let v = spec.mean + dev;
  if (metric === "freshness_min") {
    // hourly job: freshness saw-tooths between ~2 and ~12 minutes
    v = 2 + ((state.tick % 20) / 20) * 10 + dev;
  }
  // Keep healthy values well inside the normal range.
  const margin = (spec.hi - spec.lo) * 0.05;
  return clamp(v, spec.lo + (spec.lo === 0 ? 0 : margin), spec.hi - margin);
}

function ramp(af: ActiveFault, t: number): number {
  const age = t - af.startTick + 1;
  if (age <= 0) return 0;
  return Math.min(1, age / af.rampTicks);
}

function applyFault(
  state: WorldState,
  m: Partial<Record<MetricId, number>>,
  af: ActiveFault,
  t: number,
) {
  const r = ramp(af, t);
  if (r <= 0) return;
  const sev = af.severity;
  const age = t - af.startTick + 1;
  const suppressed = af.suppressedUntil !== undefined && t <= af.suppressedUntil;
  if (suppressed && af.suppressKind === "all") return;
  const throttling = t <= state.mods[af.serviceId].throttleUntil;
  const rng = state.rng;

  switch (af.fault) {
    case "crash":
      m.up = 0;
      m.error_rate = 1;
      m.rps = 0;
      m.latency_p95_ms = 0;
      m.cpu_pct = uniform(rng, 1, 3);
      m.mem_pct = uniform(rng, 4, 8);
      break;
    case "memory_leak": {
      af.acc += 6 + 2 * sev;
      m.mem_pct = Math.min(99.5, (m.mem_pct ?? 50) + af.acc * r);
      const over = Math.max(0, (m.mem_pct ?? 0) - 62);
      m.latency_p95_ms = (m.latency_p95_ms ?? 0) * (1 + over / 10);
      m.error_rate = (m.error_rate ?? 0) + Math.max(0, (m.mem_pct ?? 0) - 90) * 0.04;
      break;
    }
    case "cpu_saturation":
      m.cpu_pct = Math.min(99.5, (m.cpu_pct ?? 40) + (96 - (m.cpu_pct ?? 40)) * r + uniform(rng, 0, 3));
      m.latency_p95_ms = (m.latency_p95_ms ?? 0) * (1 + 1.1 * r);
      m.error_rate = (m.error_rate ?? 0) + 0.01 * r;
      m.queue_depth = m.queue_depth !== undefined ? m.queue_depth * (1 + 1.5 * r) : undefined;
      break;
    case "latency_spike":
      m.latency_p95_ms = (m.latency_p95_ms ?? 0) * (1 + (2.2 + 2 * sev) * r);
      break;
    case "bad_deploy":
      if (!suppressed) m.error_rate = (m.error_rate ?? 0) + (0.08 + 0.12 * sev) * r;
      m.accuracy_proxy = (m.accuracy_proxy ?? 0.93) - 0.15 * r;
      break;
    case "data_drift": {
      const growth = Math.min(1, age / 20);
      const psi = 0.27 + 0.33 * growth;
      m.drift_psi = (m.drift_psi ?? 0.05) + (psi - 0.05) * r;
      m.accuracy_proxy = (m.accuracy_proxy ?? 0.93) - Math.min(0.1, 0.02 + 0.004 * age) * r;
      break;
    }
    case "provider_rate_limit": {
      let rl = (0.3 + 0.4 * sev) * r;
      if (throttling) rl *= 0.5;
      m.rate_limited_pct = (m.rate_limited_pct ?? 0) + rl;
      m.error_rate = (m.error_rate ?? 0) + 0.5 * rl;
      m.latency_p95_ms = (m.latency_p95_ms ?? 0) * (1 + 0.3 * r);
      break;
    }
    case "cost_spike": {
      const base = m.cache_hit_rate ?? 0.6;
      m.cache_hit_rate = base - (base - 0.05) * r;
      let mult = 1 + 2 * r;
      if (throttling) mult = 1 + (mult - 1) * 0.5;
      m.cost_per_min = (m.cost_per_min ?? 1) * mult;
      break;
    }
    case "dependency_loss":
      m.dependency_ok = 0;
      m.error_rate = (m.error_rate ?? 0) + (0.3 + 0.2 * sev) * r;
      if (m.grounding_score !== undefined) m.grounding_score = m.grounding_score - (m.grounding_score - 0.4) * r;
      if (m.queue_depth !== undefined) m.queue_depth = m.queue_depth * (1 + 2 * r);
      break;
    case "failing_jobs":
      m.job_fail_rate = (m.job_fail_rate ?? 0) + (0.3 + 0.5 * sev) * r;
      if (m.queue_depth !== undefined) m.queue_depth = m.queue_depth * (1 + r);
      break;
    case "stale_features":
      af.acc += 6 + 2 * sev;
      m.freshness_min = (m.freshness_min ?? 7) + af.acc * r;
      break;
  }
}

function deriveStatus(service: ServiceId, m: Partial<Record<MetricId, number>>, recovering: boolean): ServiceStatus {
  if (m.up === 0) return "down";
  if (recovering) return "recovering";
  for (const metric of SERVICES[service].metrics) {
    const v = m[metric];
    if (v === undefined) continue;
    const spec = metricSpec(service, metric);
    const w = Math.max(spec.hi - spec.lo, Math.abs(spec.mean) * 0.1, 0.01);
    if (v < spec.lo - 0.25 * w || v > spec.hi + 0.25 * w) return "degraded";
  }
  return "healthy";
}

/** Advance the simulation one tick (5 simulated seconds). */
export function step(state: WorldState): void {
  state.tick += 1;
  const t = state.tick;
  const rng: RngState = state.rng;

  // Scheduled faults (guided demo).
  const due = state.scheduled.filter((s) => s.atTick <= t);
  state.scheduled = state.scheduled.filter((s) => s.atTick > t);
  for (const s of due) {
    state.tick -= 1; // inject so the fault starts this tick
    injectFault(state, s.serviceId, s.fault);
    state.tick += 1;
  }

  // Land pending action effects.
  const landing = state.pendingEffects.filter((p) => p.landTick <= t);
  state.pendingEffects = state.pendingEffects.filter((p) => p.landTick > t);
  for (const p of landing) landEffect(state, p.serviceId, p.action);

  for (const id of SERVICE_IDS) {
    const def = SERVICES[id];
    const svc = state.services[id];
    const mods = state.mods[id];
    const m: Partial<Record<MetricId, number>> = {};
    for (const metric of def.metrics) m[metric] = healthyValue(state, id, metric);

    // Generic modifiers (action costs).
    if (svc.replicas > BASE_REPLICAS && t > mods.scaleUntil) svc.replicas = BASE_REPLICAS;
    if (svc.replicas > BASE_REPLICAS) {
      m.cpu_pct = Math.max(metricSpec(id, "cpu_pct").lo + 1, (m.cpu_pct ?? 0) * 0.85);
    }
    if (t <= mods.throttleUntil) {
      m.rps = (m.rps ?? 0) * 0.6;
      m.cpu_pct = (m.cpu_pct ?? 0) * 0.85;
    }
    if (t > mods.coldCacheUntil) svc.cache.warm = true;
    if (id === "llm-gateway" && svc.provider === "backup") {
      m.latency_p95_ms = (m.latency_p95_ms ?? 0) * 1.08;
    }

    // Faults (ground truth effects).
    const af = state.truth.activeFaults.find((f) => f.serviceId === id);
    if (af) applyFault(state, m, af, t);

    // Restart downtime cost.
    const pend = state.pendingEffects.find((p) => p.serviceId === id);
    if (pend?.action === "restart_service") {
      m.up = 0;
      m.error_rate = 1;
      m.rps = 0;
      m.latency_p95_ms = 0;
      m.cpu_pct = 2;
      m.mem_pct = 5;
    }

    // Harmless noise blips (test false positives).
    if (state.noise) {
      const b = state.blips[id];
      if (b && t > b.until) state.blips[id] = null;
      if (!state.blips[id] && chance(rng, NOISE_BLIP_P)) {
        const metric: MetricId = pick(rng, ["latency_p95_ms", "cpu_pct"] as MetricId[]);
        state.blips[id] = {
          until: t + (chance(rng, 0.9) ? 0 : 1),
          metric,
          factor: metric === "latency_p95_ms" ? uniform(rng, 1.2, 1.45) : uniform(rng, 1.1, 1.25),
        };
      }
      const blip = state.blips[id];
      if (blip && m[blip.metric] !== undefined && m.up !== 0) {
        m[blip.metric] = Math.min(blip.metric === "cpu_pct" ? 99 : Infinity, (m[blip.metric] as number) * blip.factor);
      }
    }

    // Round for storage.
    const point: MetricPoint = { t };
    for (const metric of def.metrics) {
      const v = m[metric];
      if (v === undefined || Number.isNaN(v)) continue;
      point[metric] = Math.round(Math.max(0, v) * 10000) / 10000;
    }
    const h = state.history[id];
    h.push(point);
    if (h.length > HISTORY_LEN) h.splice(0, h.length - HISTORY_LEN);

    svc.status = deriveStatus(id, point, !!pend);

    // Logs.
    if (af && ramp(af, t) > 0 && chance(rng, 0.6)) {
      state.logs.push(faultLine(rng, t, id, af.fault));
    } else if (chance(rng, 0.12)) {
      state.logs.push(healthyLine(rng, t, id));
    }
  }
  trimLogs(state);
  // keep rng touched deterministically even if unused
  void next;
}

export function stepN(state: WorldState, n: number) {
  for (let i = 0; i < n; i++) step(state);
}

/** Random fault for the showcase world. */
export function randomFault(state: WorldState): { serviceId: ServiceId; fault: FaultId } | null {
  const free = SERVICE_IDS.filter((s) => !state.truth.activeFaults.some((f) => f.serviceId === s));
  if (free.length === 0) return null;
  const serviceId = pick(state.rng, free);
  const options = (Object.keys(FAULTS) as FaultId[]).filter((f) => FAULTS[f].services.includes(serviceId));
  return { serviceId, fault: pick(state.rng, options) };
}

export function logsFor(state: WorldState, service: ServiceId, n: number): LogLine[] {
  return state.logs.filter((l) => l.service === service).slice(-n);
}
