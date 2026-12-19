import { ACTIONS, FAULTS, actionsForService, type ActionId, type FaultId, type ServiceId } from "@/sim/catalog";

/**
 * Static playbook prior P(action fixes fault). It encodes a generic SRE
 * runbook, which is deliberately imperfect: for some faults the "first
 * reflex" (e.g. clear the cache, throttle) is ranked above the real fix.
 * Outcome-based learning is what corrects these over time.
 */
const OVERRIDES: Partial<Record<FaultId, Partial<Record<ActionId, number>>>> = {
  memory_leak: { clear_cache: 0.7, restart_service: 0.6 },
  latency_spike: { clear_cache: 0.65, scale_out: 0.6 },
  cost_spike: { throttle_traffic: 0.65, clear_cache: 0.6 },
  provider_rate_limit: { throttle_traffic: 0.7, failover_provider: 0.6 },
  data_drift: { rollback_model: 0.7, trigger_retrain: 0.6 },
};

export function playbookPrior(fault: FaultId, action: ActionId): number {
  const o = OVERRIDES[fault]?.[action];
  if (o !== undefined) return o;
  const def = FAULTS[fault];
  if (def.correct === action) return 0.9;
  if (def.partial === action) return 0.45;
  if (action === "restart_service") return 0.2;
  return 0.05;
}

export function playbookFor(service: ServiceId, fault: FaultId) {
  return actionsForService(service)
    .map((a) => ({ action: a, prior: playbookPrior(fault, a), risk: ACTIONS[a].risk }))
    .sort((x, y) => y.prior - x.prior);
}

/** The static playbook table shown on /playbooks. */
export function staticPlaybook() {
  return (Object.keys(FAULTS) as FaultId[]).map((f) => ({
    fault: f,
    label: FAULTS[f].label,
    services: FAULTS[f].services,
    ranked: [...new Set(FAULTS[f].services.flatMap((s) => actionsForService(s)))]
      .map((a) => ({ action: a, prior: playbookPrior(f, a), risk: ACTIONS[a].risk }))
      .sort((x, y) => y.prior - x.prior)
      .slice(0, 4),
  }));
}
