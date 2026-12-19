/**
 * Per-incident state machine:
 * detected → diagnosing → [awaiting_approval] → recovering → verifying →
 *   resolved (watch window) | next attempt | escalated
 */
import { ACTIONS, FAULTS, SERVICE_IDS, type ActionId, type FaultId, type ServiceId } from "@/sim/catalog";
import type { ModelBundle } from "@/ml/models";
import { diagnose } from "./diagnose";
import { decide } from "./decide";
import { indexStats, statKey, type StatsIndex } from "./learning";
import {
  activeRecoveries,
  needsApproval,
  recordBreakerFailure,
  setCooldown,
  type GuardState,
} from "./guardrails";
import { currentlyUnhealthy, probe } from "./verify";
import { similarityQuery, type RetrievalStore } from "./retrieve";
import { templatePostmortem } from "./postmortem";
import type {
  ActionStat,
  AgentSettings,
  Incident,
  IncidentAction,
  IncidentEvent,
  Mode,
  Observation,
  ServiceDetection,
} from "./types";

export const WATCH_TICKS = 15;
/** Fail verification early when this many probes in a row are unhealthy. */
export const FAST_FAIL_PROBES = 5;

export interface AgentStore extends RetrievalStore {
  getActionStats(): Promise<ActionStat[]>;
  recordOutcome(fault: string, action: ActionId, success: boolean): Promise<void>;
}

export type Platform = {
  execute(service: ServiceId, action: ActionId): { ok: true; landTick: number } | { ok: false; reason: string };
};

export type AgentContext = {
  worldId: string;
  tick: number;
  mode: Mode;
  settings: AgentSettings;
  obs: Observation;
  detections: Record<ServiceId, ServiceDetection>;
  /** Open incidents plus resolved ones still inside their watch window. Mutated. */
  incidents: Incident[];
  guard: GuardState;
  platform: Platform;
  store: AgentStore;
  models: ModelBundle;
  newId: () => string;
  useClassifier?: boolean;
};

export type AdvanceResult = {
  created: Incident[];
  diagnosed: Incident[];
  closed: Incident[];
};

export function addEvent(inc: Incident, tick: number, step: IncidentEvent["step"], message: string, data?: unknown) {
  inc.events.push({ tick, step, message, data });
  inc.dirty = true;
}

class StatsCache {
  idx: StatsIndex | null = null;
  constructor(private store: AgentStore) {}
  async get(): Promise<StatsIndex> {
    if (!this.idx) this.idx = indexStats(await this.store.getActionStats());
    return this.idx;
  }
  async record(fault: string, action: ActionId, success: boolean) {
    await this.store.recordOutcome(fault, action, success);
    const idx = await this.get();
    const k = statKey(fault, action);
    const e = idx.get(k) ?? { s: 0, f: 0 };
    if (success) e.s += 1;
    else e.f += 1;
    idx.set(k, e);
  }
}

function newIncident(ctx: AgentContext, det: ServiceDetection): Incident {
  return {
    id: ctx.newId(),
    worldId: ctx.worldId,
    serviceId: det.serviceId,
    status: "detected",
    detectedTick: ctx.tick,
    resolvedTick: null,
    detection: {
      rules: det.rules,
      anomaly: det.anomaly,
      threshold: det.threshold,
      firstRawTick: ctx.tick - det.streak + 1,
    },
    diagnosis: null,
    llmDiagnosis: null,
    llmNote: null,
    finalFault: null,
    confidence: null,
    similarIds: [],
    similar: [],
    postmortem: null,
    groundTruth: null,
    attempts: 0,
    watchUntil: null,
    verifyStart: null,
    healthyStreak: 0,
    waitingNote: null,
    actions: [],
    events: [],
    dirty: true,
    isNew: true,
  };
}

function currentAction(inc: Incident): IncidentAction | undefined {
  return [...inc.actions].reverse().find((a) => a.status === "executing");
}

function proposedAction(inc: Incident): IncidentAction | undefined {
  return [...inc.actions].reverse().find((a) => a.status === "proposed" || a.status === "approved");
}

async function runDiagnosis(ctx: AgentContext, inc: Incident, first: boolean) {
  const det = ctx.detections[inc.serviceId];
  const d = diagnose(ctx.obs, det, ctx.models, { useClassifier: ctx.useClassifier ?? true });
  const changed = !inc.diagnosis || inc.diagnosis.fault !== d.fault;
  inc.diagnosis = d;
  inc.finalFault = d.fault;
  inc.confidence = d.confidence;
  inc.dirty = true;
  if (first && ctx.settings.useRetrieval) {
    const q = similarityQuery(inc.serviceId, d.fault, det.rules.map((r) => r.id));
    inc.similar = await ctx.store.findSimilar(ctx.worldId, inc.serviceId, q, inc.id);
    inc.similarIds = inc.similar.map((s) => s.id);
    if (inc.similar.length) {
      addEvent(inc, ctx.tick, "collect", `Found ${inc.similar.length} similar past incident(s)`, { ids: inc.similarIds });
    }
  }
  if (first || changed) {
    addEvent(inc, ctx.tick, "analyze", d.summary, { top3: d.top3 });
  }
}

async function tryDecide(ctx: AgentContext, inc: Incident, stats: StatsCache, closed: Incident[]) {
  if (!inc.diagnosis) return;
  // Already waiting on a human for a proposed action?
  const pending = proposedAction(inc);
  if (pending && pending.status === "proposed" && inc.status === "awaiting_approval") {
    // In autonomous mode, re-check: new evidence may raise confidence enough to act alone.
    if (ctx.mode === "autonomous" && pending.decidedBy === "agent") {
      const need = needsApproval(ctx.mode, pending.action, inc.diagnosis, ctx.settings);
      if (!need.needed) {
        addEvent(inc, ctx.tick, "decide", `Confidence now ${(inc.diagnosis.confidence * 100).toFixed(0)}%: acting without approval`);
        pending.status = "approved";
        await execute(ctx, inc, pending);
      }
    }
    return;
  }
  if (ctx.mode === "observe" && pending) return; // already recorded what it would do

  const idx = await stats.get();
  const decision = decide({
    service: inc.serviceId,
    fault: inc.diagnosis.fault,
    incident: inc,
    stats: idx,
    learning: ctx.settings.learning,
    similar: inc.similar,
    guard: ctx.guard,
    tick: ctx.tick,
  });
  if (!decision.choice) {
    escalate(ctx, inc, "No safe action left to try", closed);
    return;
  }
  const c = decision.choice;
  if (ctx.mode === "autonomous" && activeRecoveries(ctx.incidents) >= ctx.settings.maxConcurrent) {
    if (inc.waitingNote !== "slot") {
      addEvent(inc, ctx.tick, "decide", `Waiting: ${ctx.settings.maxConcurrent} recoveries already running (max concurrent)`);
      inc.waitingNote = "slot";
    }
    inc.status = "diagnosing";
    return;
  }
  const action: IncidentAction = {
    id: ctx.newId(),
    attempt: inc.attempts + 1,
    action: c.action,
    risk: ACTIONS[c.action].risk,
    status: "proposed",
    decidedBy: "agent",
    reason: decision.reason,
    score: c.score,
    startedTick: null,
    endedTick: null,
    verification: [],
  };
  inc.actions.push(action);
  inc.dirty = true;
  inc.waitingNote = null;

  if (ctx.mode === "observe") {
    inc.status = "diagnosing";
    addEvent(inc, ctx.tick, "decide", `Observe-only mode: would run ${c.action} (${decision.reason})`);
    return;
  }
  const need = needsApproval(ctx.mode, c.action, inc.diagnosis, ctx.settings);
  if (need.needed) {
    inc.status = "awaiting_approval";
    action.reason = `${decision.reason}. Needs approval: ${need.reason}`;
    addEvent(inc, ctx.tick, "decide", `Proposed ${c.action}; waiting for approval (${need.reason})`, { candidates: decision.candidates.slice(0, 4) });
    return;
  }
  addEvent(inc, ctx.tick, "decide", `Chose ${c.action}: ${decision.reason}`, { candidates: decision.candidates.slice(0, 4) });
  action.status = "approved";
  await execute(ctx, inc, action);
}

async function execute(ctx: AgentContext, inc: Incident, action: IncidentAction) {
  const r = ctx.platform.execute(inc.serviceId, action.action);
  if (!r.ok) {
    addEvent(inc, ctx.tick, "recover", `Could not start ${action.action}: ${r.reason}. Will retry.`);
    return;
  }
  action.status = "executing";
  action.startedTick = ctx.tick;
  inc.attempts += 1;
  action.attempt = inc.attempts;
  inc.status = "recovering";
  inc.verifyStart = r.landTick;
  inc.healthyStreak = 0;
  setCooldown(ctx.guard, inc.serviceId, action.action, ctx.tick, ctx.settings);
  addEvent(inc, ctx.tick, "recover", `Executing ${ACTIONS[action.action].label} (attempt ${inc.attempts}, risk ${action.risk}); effect expected in ${r.landTick - ctx.tick} tick(s)`);
  inc.dirty = true;
}

function escalate(ctx: AgentContext, inc: Incident, why: string, closed: Incident[]) {
  inc.status = "escalated";
  inc.watchUntil = null;
  inc.waitingNote = null;
  for (const a of inc.actions) if (a.status === "proposed" || a.status === "approved") a.status = "rejected";
  addEvent(inc, ctx.tick, "human", `Escalated to on-call: ${why}`);
  inc.postmortem = templatePostmortem(inc);
  closed.push(inc);
}

async function failAction(
  ctx: AgentContext,
  inc: Incident,
  action: IncidentAction,
  why: string,
  stats: StatsCache,
  closed: Incident[],
) {
  action.status = "failed";
  action.endedTick = ctx.tick;
  const fault = inc.diagnosis?.fault ?? "unknown";
  await stats.record(fault, action.action, false);
  addEvent(inc, ctx.tick, "learn", `${action.action} recorded as a failure for ${fault}`);
  const opened = recordBreakerFailure(ctx.guard, action.action, ctx.tick);
  if (opened) addEvent(inc, ctx.tick, "learn", `Circuit breaker opened for ${action.action} (3 failures in 50 ticks)`);
  addEvent(inc, ctx.tick, "verify", why);
  if (inc.attempts >= ctx.settings.maxAttempts) {
    escalate(ctx, inc, `${inc.attempts} attempts failed (max ${ctx.settings.maxAttempts})`, closed);
    return;
  }
  inc.status = "diagnosing";
  inc.resolvedTick = null;
  inc.watchUntil = null;
  inc.verifyStart = null;
  inc.healthyStreak = 0;
}

/** Advance every incident one tick and open new ones for new signals. */
export async function advance(ctx: AgentContext): Promise<AdvanceResult> {
  const stats = new StatsCache(ctx.store);
  const created: Incident[] = [];
  const diagnosed: Incident[] = [];
  const closed: Incident[] = [];
  const t = ctx.tick;

  for (const inc of ctx.incidents) {
    const s = inc.serviceId;
    const det = ctx.detections[s];
    const sobs = ctx.obs.services[s];

    switch (inc.status) {
      case "resolved": {
        if (inc.watchUntil === null) break;
        const last = [...inc.actions].reverse().find((a) => a.status === "succeeded");
        const back = det.signal && currentlyUnhealthy(sobs, det);
        const now = back ? diagnose(ctx.obs, det, ctx.models, { useClassifier: ctx.useClassifier ?? true }) : null;
        if (now && inc.diagnosis && now.fault !== inc.diagnosis.fault && now.confidence >= ctx.settings.minConfidence) {
          // A different fault, not a relapse: the old fix held, and the new
          // problem gets its own incident (opened below, now that the watch ends).
          inc.watchUntil = null;
          if (last) {
            await stats.record(inc.diagnosis.fault, last.action, true);
            addEvent(
              inc,
              t,
              "learn",
              `New, different problem on this service (${faultLabel(now.fault)}): ${last.action} recorded as a success for ${inc.diagnosis.fault}`,
            );
          }
          inc.dirty = true;
        } else if (back) {
          // Relapse inside the watch window.
          addEvent(inc, t, "detect", `Relapse detected ${(t - (inc.resolvedTick ?? t)) * 5} s after recovery`);
          inc.status = "diagnosing";
          inc.resolvedTick = null;
          inc.watchUntil = null;
          inc.groundTruth = null;
          inc.postmortem = null;
          if (last) {
            await failAction(ctx, inc, last, `${last.action} only helped temporarily (relapse)`, stats, closed);
          }
          if (inc.status === "diagnosing") {
            await runDiagnosis(ctx, inc, false);
            await tryDecide(ctx, inc, stats, closed);
          }
        } else if (t >= inc.watchUntil) {
          inc.watchUntil = null;
          if (last && inc.diagnosis) {
            await stats.record(inc.diagnosis.fault, last.action, true);
            addEvent(inc, t, "learn", `No relapse in ${WATCH_TICKS * 5} s: ${last.action} recorded as a success for ${inc.diagnosis.fault}`);
          }
          inc.dirty = true;
        }
        break;
      }
      case "detected":
      case "diagnosing":
      case "awaiting_approval": {
        // Healed on its own (or chaos cleared) with nothing in flight?
        inc.healthyStreak = det.raw && currentlyUnhealthy(sobs, det) ? 0 : inc.healthyStreak + 1;
        if (inc.healthyStreak >= ctx.settings.verifyTicks + 2 && !sobs.inFlight) {
          inc.status = "resolved";
          inc.resolvedTick = t;
          for (const a of inc.actions) if (a.status === "proposed" || a.status === "approved") a.status = "rejected";
          addEvent(inc, t, "verify", `Service healthy for ${inc.healthyStreak} ticks without an action: closed as self-recovered`);
          inc.postmortem = templatePostmortem(inc);
          closed.push(inc);
          break;
        }
        if (det.raw) {
          const wasFirst = !inc.diagnosis;
          await runDiagnosis(ctx, inc, wasFirst);
          if (wasFirst) {
            inc.status = "diagnosing";
            diagnosed.push(inc);
          }
        }
        if (inc.diagnosis) await tryDecide(ctx, inc, stats, closed);
        break;
      }
      case "recovering": {
        const a = currentAction(inc);
        if (!a) {
          inc.status = "diagnosing";
          break;
        }
        if (inc.verifyStart !== null && t >= inc.verifyStart) {
          inc.status = "verifying";
          addEvent(inc, t, "verify", `Effect of ${a.action} landed; verifying (${ctx.settings.verifyTicks} healthy ticks needed)`);
        } else break;
      }
      // falls through
      case "verifying": {
        const a = currentAction(inc);
        if (!a) {
          inc.status = "diagnosing";
          break;
        }
        const p = probe(t, sobs, det);
        a.verification.push(p);
        inc.healthyStreak = p.healthy ? inc.healthyStreak + 1 : 0;
        inc.dirty = true;
        if (inc.healthyStreak >= ctx.settings.verifyTicks) {
          a.status = "succeeded";
          a.endedTick = t;
          inc.status = "resolved";
          inc.resolvedTick = t;
          inc.watchUntil = t + WATCH_TICKS;
          addEvent(inc, t, "verify", `Recovered: ${inc.healthyStreak} healthy ticks in a row after ${a.action}`);
          inc.postmortem = templatePostmortem(inc);
          closed.push(inc);
        } else if (
          (inc.verifyStart !== null && t - inc.verifyStart >= ctx.settings.verifyTimeout) ||
          a.verification.slice(-FAST_FAIL_PROBES).filter((v) => !v.healthy).length === FAST_FAIL_PROBES
        ) {
          const timedOut = inc.verifyStart !== null && t - inc.verifyStart >= ctx.settings.verifyTimeout;
          const why = timedOut
            ? `Verification timed out after ${ctx.settings.verifyTimeout} ticks`
            : `No improvement: ${FAST_FAIL_PROBES} unhealthy probes in a row`;
          await failAction(ctx, inc, a, why, stats, closed);
          if ((inc.status as Incident["status"]) === "diagnosing") {
            if (det.raw) await runDiagnosis(ctx, inc, false);
            await tryDecide(ctx, inc, stats, closed);
          }
        }
        break;
      }
      default:
        break;
    }
  }

  // New signals → new incidents (one open incident per service).
  for (const s of SERVICE_IDS) {
    const det = ctx.detections[s];
    if (!det.signal) continue;
    const busy = ctx.incidents.some(
      (i) => i.serviceId === s && (i.status !== "resolved" || i.watchUntil !== null) && i.status !== "rejected",
    );
    if (busy) {
      const open = ctx.incidents.find((i) => i.serviceId === s && i.status !== "resolved");
      if (open && det.rules.length) {
        // add new rule hits as evidence
        for (const r of det.rules) {
          if (!open.detection.rules.some((x) => x.id === r.id)) {
            open.detection.rules.push(r);
            addEvent(open, t, "collect", `New evidence: ${r.label} (${r.detail})`);
          }
        }
      }
      continue;
    }
    const inc = newIncident(ctx, det);
    const ruleTxt = det.rules.length ? det.rules.map((r) => r.label).join(", ") : "anomaly only";
    addEvent(inc, t, "monitor", `Monitoring: ${s} flagged for ${det.streak} ticks in a row`);
    addEvent(inc, t, "detect", `Detected on ${s}: ${ruleTxt}; anomaly ${det.anomaly.toFixed(2)} (threshold ${det.threshold.toFixed(2)})`);
    ctx.incidents.push(inc);
    created.push(inc);
    await runDiagnosis(ctx, inc, true);
    inc.status = "diagnosing";
    diagnosed.push(inc);
    await tryDecide(ctx, inc, stats, closed);
  }

  return { created, diagnosed, closed };
}

/* ---------------- human actions ---------------- */

export async function approve(ctx: AgentContext, inc: Incident): Promise<{ ok: boolean; reason?: string }> {
  const p = proposedAction(inc);
  if (!p || p.status !== "proposed") return { ok: false, reason: "Nothing waiting for approval" };
  p.status = "approved";
  p.decidedBy = "human";
  addEvent(inc, ctx.tick, "human", `Approved ${p.action}`);
  await execute(ctx, inc, p);
  if ((p.status as IncidentAction["status"]) !== "executing") return { ok: false, reason: "Action could not start yet; try again in a moment" };
  return { ok: true };
}

export async function reject(ctx: AgentContext, inc: Incident): Promise<{ ok: boolean; reason?: string }> {
  const p = proposedAction(inc);
  if (!p || p.status !== "proposed") return { ok: false, reason: "Nothing waiting for approval" };
  p.status = "rejected";
  p.decidedBy = "human";
  addEvent(inc, ctx.tick, "human", `Rejected ${p.action}`);
  inc.status = "diagnosing";
  const closed: Incident[] = [];
  await tryDecide(ctx, inc, new StatsCache(ctx.store), closed);
  return { ok: true };
}

export function humanResolve(tick: number, inc: Incident) {
  inc.status = "resolved";
  inc.resolvedTick = tick;
  inc.watchUntil = null;
  for (const a of inc.actions) if (a.status === "proposed" || a.status === "approved") a.status = "rejected";
  addEvent(inc, tick, "human", "Marked resolved by a human");
  inc.postmortem = inc.postmortem ?? templatePostmortem(inc);
  inc.dirty = true;
}

export function faultLabel(f: string | null): string {
  return f && f in FAULTS ? FAULTS[f as FaultId].label : f ?? "unknown";
}
