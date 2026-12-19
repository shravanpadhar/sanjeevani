import type { ActionId } from "@/sim/catalog";
import type { ActionStat } from "./types";

export type StatsIndex = Map<string, { s: number; f: number }>;

export const statKey = (fault: string, action: ActionId) => `${fault}|${action}`;

export function indexStats(stats: ActionStat[]): StatsIndex {
  const m: StatsIndex = new Map();
  for (const st of stats) m.set(statKey(st.faultType, st.action), { s: st.successes, f: st.failures });
  return m;
}

/** Laplace-smoothed success rate (s + 1) / (s + f + 2). */
export function successRate(idx: StatsIndex, fault: string, action: ActionId): number {
  const e = idx.get(statKey(fault, action));
  const s = e?.s ?? 0;
  const f = e?.f ?? 0;
  return (s + 1) / (s + f + 2);
}

export function scoreAction(prior: number, rate: number, learning: boolean): number {
  return 0.4 * prior + 0.6 * (learning ? rate : 0.5);
}
