/**
 * Ground-truth access. ONLY the engine (to label closed incidents), the
 * dataset exporter and the benchmark may import this file.
 * `src/agent/**` and `src/detect/**` are blocked by an ESLint rule.
 */
import type { FaultId, ServiceId } from "./catalog";
import type { ActiveFault, WorldState } from "./types";

export function activeFaults(state: WorldState): ActiveFault[] {
  return state.truth.activeFaults;
}

export function activeFaultOn(state: WorldState, service: ServiceId): ActiveFault | undefined {
  return state.truth.activeFaults.find((f) => f.serviceId === service);
}

/**
 * The fault that was affecting `service` at `tick` (ramp included), or null
 * when nothing was (a false alarm).
 */
export function faultAt(state: WorldState, service: ServiceId, tick: number): FaultId | null {
  const log = state.truth.faultLog;
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i];
    if (e.serviceId !== service) continue;
    const end = e.endTick ?? Number.POSITIVE_INFINITY;
    if (e.startTick <= tick && tick <= end + 2) return e.fault;
  }
  return null;
}

/**
 * Is the service anomalous by ground truth at this tick? True once the fault
 * has ramped to at least half strength (symptoms materially visible) and is
 * not suppressed by a partial fix. The first onset tick is left unlabelled
 * on purpose: its symptoms are within noise and would only blur the labels.
 */
export function isAnomalousAt(state: WorldState, service: ServiceId, tick: number): boolean {
  const af = activeFaultOn(state, service);
  if (!af) return false;
  if (tick < af.startTick) return false;
  if ((tick - af.startTick + 1) / af.rampTicks < 0.5) return false;
  if (af.suppressedUntil !== undefined && tick <= af.suppressedUntil && af.suppressKind === "all") return false;
  return true;
}
