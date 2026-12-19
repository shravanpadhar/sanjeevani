import { ACTIONS, actionsForService, type ActionId, type FaultId, type ServiceId } from "@/sim/catalog";
import { playbookPrior } from "./playbook";
import { scoreAction, successRate, type StatsIndex } from "./learning";
import { breakerOpen, onCooldown, type GuardState } from "./guardrails";
import type { Incident, SimilarIncident } from "./types";

export type Candidate = {
  action: ActionId;
  prior: number;
  rate: number;
  bonus: number;
  score: number;
  blocked?: string;
};

export type Decision = { choice: Candidate | null; candidates: Candidate[]; reason: string };

export function triedActions(inc: Incident): Set<ActionId> {
  return new Set(inc.actions.filter((a) => a.status !== "proposed" && a.status !== "approved").map((a) => a.action));
}

/**
 * score(a | f) = 0.4 · prior(a | f) + 0.6 · (s + 1) / (s + f + 2)
 * (+0.1 when the most similar past incident with the same fault was fixed by a)
 */
export function decide(args: {
  service: ServiceId;
  fault: FaultId;
  incident: Incident;
  stats: StatsIndex;
  learning: boolean;
  similar: SimilarIncident[];
  guard: GuardState;
  tick: number;
}): Decision {
  const { service, fault, incident, stats, learning, similar, guard, tick } = args;
  const tried = triedActions(incident);
  const topSimilar = similar.find((s) => s.finalFault === fault && s.resolvedBy);

  const candidates: Candidate[] = actionsForService(service).map((a) => {
    const prior = playbookPrior(fault, a);
    const rate = successRate(stats, fault, a);
    const bonus = topSimilar?.resolvedBy === a ? 0.1 : 0;
    const c: Candidate = { action: a, prior, rate, bonus, score: Math.round((scoreAction(prior, rate, learning) + bonus) * 1e4) / 1e4 };
    if (tried.has(a)) c.blocked = "already tried on this incident";
    else if (onCooldown(guard, service, a, tick)) c.blocked = "cooldown";
    else if (breakerOpen(guard, a, tick)) c.blocked = "circuit breaker open";
    return c;
  });
  candidates.sort((x, y) => y.score - x.score);
  const choice = candidates.find((c) => !c.blocked) ?? null;
  if (!choice) return { choice, candidates, reason: "No eligible action left" };

  const parts = [
    `${ACTIONS[choice.action].label}: playbook prior ${choice.prior.toFixed(2)}`,
    learning ? `learned success ${(choice.rate * 100).toFixed(0)}%` : "learning off",
  ];
  if (choice.bonus > 0 && topSimilar) parts.push(`+0.1 because a similar past incident was fixed this way`);
  const skipped = candidates.filter((c) => c.blocked && c.score > choice.score);
  if (skipped.length) parts.push(`skipped ${skipped.map((s) => `${s.action} (${s.blocked})`).join(", ")}`);
  return { choice, candidates, reason: `${parts.join("; ")} → score ${choice.score.toFixed(2)}` };
}
