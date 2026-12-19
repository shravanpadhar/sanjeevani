/**
 * One simulation step for one world: simulate → detect → agent → label.
 * Pure of I/O except through the AgentStore. Shared by the tick route,
 * the showcase cron, tests and the benchmark.
 */
import { SERVICE_IDS, type ServiceId } from "@/sim/catalog";
import { applyAction, step } from "@/sim/simulator";
import { faultAt } from "@/sim/truth";
import type { WorldState } from "@/sim/types";
import { detect, DEFAULT_DETECTOR, type DetectorConfig } from "@/detect/detector";
import { advance, type AdvanceResult, type AgentStore } from "@/agent/orchestrator";
import type { AgentSettings, Incident, Mode, Observation, ServiceDetection } from "@/agent/types";
import type { ModelBundle } from "@/ml/models";

export function observe(state: WorldState): Observation {
  const services = {} as Observation["services"];
  for (const s of SERVICE_IDS) {
    const svc = state.services[s];
    services[s] = {
      status: svc.status,
      modelVersion: svc.modelVersion,
      provider: svc.provider,
      replicas: svc.replicas,
      changes: svc.changes,
      history: state.history[s],
      inFlight: state.pendingEffects.some((p) => p.serviceId === s),
    };
  }
  return { tick: state.tick, services, logs: state.logs };
}

export type StepDeps = {
  worldId: string;
  mode: Mode;
  settings: AgentSettings;
  store: AgentStore;
  models: ModelBundle;
  newId: () => string;
  detector?: DetectorConfig;
  useClassifier?: boolean;
};

export type StepOutput = AdvanceResult & { detections: Record<ServiceId, ServiceDetection> };

export function guardFor(state: WorldState) {
  const cooldowns = {} as Record<ServiceId, WorldState["services"][ServiceId]["cooldowns"]>;
  for (const s of SERVICE_IDS) cooldowns[s] = state.services[s].cooldowns;
  return { cooldowns, breaker: state.breaker };
}

export function platformFor(state: WorldState) {
  return { execute: (service: ServiceId, action: Parameters<typeof applyAction>[2]) => applyAction(state, service, action) };
}

/** Advance the world one tick. `incidents` is mutated in place. */
export async function stepWorld(state: WorldState, incidents: Incident[], deps: StepDeps): Promise<StepOutput> {
  step(state);
  const obs = observe(state);
  const detections = detect(obs, state.detector, deps.models, deps.detector ?? DEFAULT_DETECTOR);
  const res = await advance({
    worldId: deps.worldId,
    tick: state.tick,
    mode: deps.mode,
    settings: deps.settings,
    obs,
    detections,
    incidents,
    guard: guardFor(state),
    platform: platformFor(state),
    store: deps.store,
    models: deps.models,
    newId: deps.newId,
    useClassifier: deps.useClassifier,
  });
  // Ground truth is written ONLY when an incident closes (for scoring).
  for (const inc of res.closed) {
    inc.groundTruth = faultAt(state, inc.serviceId, inc.detectedTick) ?? "none";
    inc.dirty = true;
  }
  return { ...res, detections };
}
