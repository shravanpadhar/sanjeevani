import "server-only";
import type { Repo } from "@/db/repo";
import { ensureShowcase } from "./world";
import { runSteps } from "./tick";
import { resolveByHuman } from "./tick";
import { runLlmJobs } from "./llm-jobs";

export const SHOWCASE_BATCH = 60;
/** Escalated showcase incidents are "fixed by on-call" after this many ticks. */
const ONCALL_TICKS = 20;

/** Fast-forward the public showcase world with random faults, then clean up. */
export async function runShowcase(repo: Repo) {
  const w = await ensureShowcase(repo);
  const r = await runSteps(repo, w, SHOWCASE_BATCH, { randomFaults: true });
  // Simulated on-call: close escalations that have waited long enough.
  const fresh = (await repo.getWorld(w.id)) ?? w;
  const active = await repo.loadActiveIncidents(w.id);
  let oncall = 0;
  for (const inc of active) {
    if (inc.status === "escalated" && fresh.state.tick - inc.detectedTick > ONCALL_TICKS) {
      resolveByHuman(fresh, inc);
      oncall++;
    }
  }
  if (oncall && (await repo.saveWorld(fresh, fresh.version))) await repo.saveIncidents(active);
  // Explanations for the newest few incidents only (budget-friendly).
  await runLlmJobs(repo, null, r.jobs.filter((j) => j.kind === "explain").slice(-2));
  const cleanup = await repo.cleanup();
  return { stepped: r.ok ? SHOWCASE_BATCH : 0, tick: fresh.state.tick, oncall, cleanup };
}
