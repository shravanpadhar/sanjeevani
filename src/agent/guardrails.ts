import { ACTIONS, type ActionId, type ServiceId } from "@/sim/catalog";
import type { BreakerState } from "@/sim/types";
import type { AgentSettings, Diagnosis, Incident, Mode } from "./types";

export const BREAKER_WINDOW = 50;
export const BREAKER_FAILURES = 3;
export const BREAKER_OPEN_TICKS = 50;
export const HIGH_RISK_AUTONOMOUS_CONFIDENCE = 0.8;

export type GuardState = {
  cooldowns: Record<ServiceId, Partial<Record<ActionId, number>>>;
  breaker: Partial<Record<ActionId, BreakerState>>;
};

export function onCooldown(g: GuardState, service: ServiceId, action: ActionId, tick: number): boolean {
  return (g.cooldowns[service][action] ?? -1) > tick;
}

export function breakerOpen(g: GuardState, action: ActionId, tick: number): boolean {
  return (g.breaker[action]?.openUntil ?? -1) > tick;
}

export function recordBreakerFailure(g: GuardState, action: ActionId, tick: number): boolean {
  const b = g.breaker[action] ?? { failures: [], openUntil: -1 };
  b.failures = [...b.failures.filter((t) => tick - t < BREAKER_WINDOW), tick];
  let opened = false;
  if (b.failures.length >= BREAKER_FAILURES) {
    b.openUntil = tick + BREAKER_OPEN_TICKS;
    b.failures = [];
    opened = true;
  }
  g.breaker[action] = b;
  return opened;
}

export function setCooldown(g: GuardState, service: ServiceId, action: ActionId, tick: number, settings: AgentSettings) {
  g.cooldowns[service][action] = tick + settings.cooldownTicks;
}

export type ApprovalNeed = { needed: false } | { needed: true; reason: string };

/** Does this action need a human before it runs? */
export function needsApproval(mode: Mode, action: ActionId, diag: Diagnosis, settings: AgentSettings): ApprovalNeed {
  if (mode === "supervised") return { needed: true, reason: "Supervised mode: every action needs approval" };
  if (diag.confidence < settings.minConfidence) {
    return {
      needed: true,
      reason: `Confidence ${(diag.confidence * 100).toFixed(0)}% is below the ${(settings.minConfidence * 100).toFixed(0)}% threshold`,
    };
  }
  if (ACTIONS[action].risk === "high" && diag.confidence < HIGH_RISK_AUTONOMOUS_CONFIDENCE) {
    return { needed: true, reason: `High-risk action with confidence below ${HIGH_RISK_AUTONOMOUS_CONFIDENCE * 100}%` };
  }
  return { needed: false };
}

export function activeRecoveries(incidents: Incident[]): number {
  return incidents.filter((i) => i.status === "recovering" || i.status === "verifying").length;
}
