import "server-only";
import { approve as agentApprove, reject as agentReject } from "@/agent/orchestrator";
import type { Repo, WorldRow } from "@/db/repo";
import { HttpError } from "@/lib/http";
import { audit } from "@/lib/audit";
import { resolveByHuman, snapshotFor, withAgent } from "./tick";

async function run(repo: Repo, world: WorldRow, id: string, kind: "approve" | "reject" | "resolve") {
  const { result, saved } = await withAgent(repo, world, async (ctx, incidents) => {
    let inc = incidents.find((i) => i.id === id);
    if (!inc) {
      // a visitor can't touch another world's incident: lookup is scoped to their world
      const other = await repo.getIncident(world.id, id);
      if (!other) throw new HttpError("NOT_FOUND", "Incident not found");
      inc = other;
      incidents.push(inc);
    }
    if (kind === "resolve") {
      if (inc.status !== "escalated" && inc.status !== "awaiting_approval" && inc.status !== "diagnosing") {
        throw new HttpError("CONFLICT", `Incident is ${inc.status}; only open or escalated incidents can be resolved by hand`);
      }
      resolveByHuman(world, inc);
      return { ok: true };
    }
    const r = kind === "approve" ? await agentApprove(ctx, inc) : await agentReject(ctx, inc);
    if (!r.ok) throw new HttpError("CONFLICT", r.reason ?? "Not possible right now");
    return r;
  });
  if (!saved) throw new HttpError("CONFLICT", "The sandbox was busy; try again");
  await audit(repo, `visitor:${world.id}`, `incident.${kind}`, { id });
  return { ...result, snapshot: await snapshotFor(repo, (await repo.getWorld(world.id)) ?? world) };
}

export const approve = (repo: Repo, world: WorldRow, id: string) => run(repo, world, id, "approve");
export const reject = (repo: Repo, world: WorldRow, id: string) => run(repo, world, id, "reject");
export const resolve = (repo: Repo, world: WorldRow, id: string) => run(repo, world, id, "resolve");
