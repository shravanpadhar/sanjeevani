import { clearFaults, injectFault, scheduleFault } from "@/sim/simulator";
import { snapshotFor } from "@/engine/tick";
import { HttpError, handle, ok } from "@/lib/http";
import { requireWorld } from "@/lib/session";
import { rateLimit } from "@/lib/ratelimit";
import { audit } from "@/lib/audit";

export const runtime = "nodejs";

/** Guided demo: crash on llm-gateway → +2 memory_leak on inference-api → +6 stale_features on feature-pipeline. */
export const POST = handle(async () => {
  const { repo, world } = await requireWorld();
  await rateLimit(repo, "chaos", world.id);
  clearFaults(world.state);
  const r = injectFault(world.state, "llm-gateway", "crash");
  if (!r.ok) throw new HttpError("CONFLICT", r.reason);
  scheduleFault(world.state, 2, "inference-api", "memory_leak");
  scheduleFault(world.state, 6, "feature-pipeline", "stale_features");
  if (world.mode !== "autonomous") {
    world.mode = "autonomous";
  }
  if (!(await repo.saveWorld(world, world.version))) throw new HttpError("CONFLICT", "The sandbox was busy; try again");
  await audit(repo, `visitor:${world.id}`, "chaos.demo", null);
  return ok({ snapshot: await snapshotFor(repo, world) });
});
