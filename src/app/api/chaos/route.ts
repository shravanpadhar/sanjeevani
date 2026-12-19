import { z } from "zod";
import { FAULT_IDS, SERVICE_IDS } from "@/sim/catalog";
import { clearFaults, injectFault } from "@/sim/simulator";
import { snapshotFor } from "@/engine/tick";
import { HttpError, handle, ok, readJson } from "@/lib/http";
import { requireWorld } from "@/lib/session";
import { rateLimit } from "@/lib/ratelimit";
import { audit } from "@/lib/audit";

export const runtime = "nodejs";

const Body = z.object({ serviceId: z.enum(SERVICE_IDS), fault: z.enum(FAULT_IDS) });

export const POST = handle(async (req: Request) => {
  const { serviceId, fault } = Body.parse(await readJson(req));
  const { repo, world } = await requireWorld();
  await rateLimit(repo, "chaos", world.id);
  const r = injectFault(world.state, serviceId, fault);
  if (!r.ok) throw new HttpError(r.reason.includes("already") ? "CONFLICT" : "BAD_REQUEST", r.reason);
  if (!(await repo.saveWorld(world, world.version))) throw new HttpError("CONFLICT", "The sandbox was busy; try again");
  await audit(repo, `visitor:${world.id}`, "chaos.inject", { serviceId, fault });
  return ok({ snapshot: await snapshotFor(repo, world) });
});

export const DELETE = handle(async () => {
  const { repo, world } = await requireWorld();
  clearFaults(world.state);
  if (!(await repo.saveWorld(world, world.version))) throw new HttpError("CONFLICT", "The sandbox was busy; try again");
  await audit(repo, `visitor:${world.id}`, "chaos.clear", null);
  return ok({ snapshot: await snapshotFor(repo, world) });
});
