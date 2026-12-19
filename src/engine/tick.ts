import "server-only";
import crypto from "node:crypto";
import type { Repo, WorldRow } from "@/db/repo";
import type { Incident } from "@/agent/types";
import { loadModels } from "@/ml/models";
import { injectFault, randomFault } from "@/sim/simulator";
import { chance } from "@/sim/rng";
import { humanFix } from "@/sim/simulator";
import { humanResolve, type AgentContext } from "@/agent/orchestrator";
import { DEFAULT_DETECTOR, detect } from "@/detect/detector";
import { guardFor, observe, platformFor, stepWorld } from "./core";
import { buildSnapshot, type Snapshot } from "./snapshot";
import type { RcaInput } from "@/llm/prompts";

export const TICK_MS = 5000;
export const LOCK_MS = 4000;
export const MAX_CATCHUP = 12;

export type LlmJob = { kind: "explain"; incident: Incident; input: RcaInput } | { kind: "postmortem"; incident: Incident };

export type TickResult = { snapshot: Snapshot; stepped: number; jobs: LlmJob[] };

export function rcaInputFor(w: WorldRow, inc: Incident): RcaInput {
  const s = w.state;
  return {
    serviceId: inc.serviceId,
    rules: inc.detection.rules,
    anomaly: inc.detection.anomaly,
    threshold: inc.detection.threshold,
    history: s.history[inc.serviceId].slice(-12),
    logs: s.logs.filter((l) => l.service === inc.serviceId).slice(-8),
    changes: s.services[inc.serviceId].changes,
    top3: inc.diagnosis?.top3 ?? [],
  };
}

export async function snapshotFor(repo: Repo, w: WorldRow): Promise<Snapshot> {
  const [active, recent] = await Promise.all([repo.loadActiveIncidents(w.id), repo.recentIncidents(w.id, 12)]);
  return buildSnapshot(w, active, recent);
}

/**
 * Run `n` steps on an already-loaded world. Shared by the tick route and the
 * showcase cron. Saves world (version check) and incidents.
 */
export async function runSteps(repo: Repo, w: WorldRow, n: number, opts: { randomFaults?: boolean } = {}): Promise<{ ok: boolean; jobs: LlmJob[]; incidents: Incident[] }> {
  const models = loadModels();
  const incidents = await repo.loadActiveIncidents(w.id);
  const jobs: LlmJob[] = [];
  const expected = w.version;
  for (let i = 0; i < n; i++) {
    if (opts.randomFaults && chance(w.state.rng, 0.06)) {
      const f = randomFault(w.state);
      if (f) injectFault(w.state, f.serviceId, f.fault);
    }
    const out = await stepWorld(w.state, incidents, {
      worldId: w.id,
      mode: w.mode,
      settings: w.settings,
      store: repo,
      models,
      newId: () => crypto.randomUUID(),
    });
    for (const inc of out.diagnosed) {
      inc.llmNote = { status: "pending" };
      jobs.push({ kind: "explain", incident: inc, input: rcaInputFor(w, inc) });
    }
    for (const inc of out.closed) jobs.push({ kind: "postmortem", incident: inc });
  }
  w.tick = w.state.tick;
  const saved = await repo.saveWorld(w, expected);
  if (!saved) return { ok: false, jobs: [], incidents };
  await repo.saveIncidents(incidents);
  return { ok: true, jobs, incidents };
}

/** POST /api/tick: claim the lock, catch up at most 12 steps, persist, snapshot. */
export async function tickWorld(repo: Repo, worldId: string, nowMs = Date.now()): Promise<TickResult | null> {
  const claimed = await repo.claimTick(worldId, LOCK_MS);
  if (!claimed) {
    const w = await repo.getWorld(worldId);
    if (!w) return null;
    return { snapshot: await snapshotFor(repo, w), stepped: 0, jobs: [] };
  }
  const prev = claimed.lastTickAt.getTime();
  const elapsed = nowMs - prev;
  const steps = Math.max(1, Math.min(MAX_CATCHUP, Math.floor(elapsed / TICK_MS)));
  // Carry the leftover time to the next tick instead of dropping it. If we are
  // further behind than the catch-up cap, the rest is skipped (world idles).
  claimed.lastTickAt = new Date(elapsed >= (MAX_CATCHUP + 1) * TICK_MS ? nowMs : Math.min(nowMs, prev + steps * TICK_MS));
  const r = await runSteps(repo, claimed, steps);
  const w = r.ok ? claimed : (await repo.getWorld(worldId)) ?? claimed;
  return { snapshot: await snapshotFor(repo, w), stepped: r.ok ? steps : 0, jobs: r.jobs };
}

/**
 * Load a world plus its active incidents, build an agent context at the
 * current tick, run `fn`, then persist. For approve / reject / resolve.
 */
export async function withAgent<T>(
  repo: Repo,
  w: WorldRow,
  fn: (ctx: AgentContext, incidents: Incident[]) => Promise<T>,
): Promise<{ result: T; saved: boolean }> {
  const incidents = await repo.loadActiveIncidents(w.id);
  const obs = observe(w.state);
  const models = loadModels();
  const detections = detect(obs, { streak: { ...w.state.detector.streak }, cpuHigh: {} }, models, DEFAULT_DETECTOR);
  const ctx: AgentContext = {
    worldId: w.id,
    tick: w.state.tick,
    mode: w.mode,
    settings: w.settings,
    obs,
    detections,
    incidents,
    guard: guardFor(w.state),
    platform: platformFor(w.state),
    store: repo,
    models,
    newId: () => crypto.randomUUID(),
  };
  const result = await fn(ctx, incidents);
  const saved = await repo.saveWorld(w, w.version);
  if (saved) await repo.saveIncidents(incidents);
  return { result, saved };
}

export function resolveByHuman(w: WorldRow, inc: Incident) {
  humanFix(w.state, inc.serviceId);
  humanResolve(w.state.tick, inc);
}
