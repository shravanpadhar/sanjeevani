import { resetWorld } from "@/engine/world";
import { snapshotFor } from "@/engine/tick";
import { handle, ok } from "@/lib/http";
import { requireWorld } from "@/lib/session";
import { audit } from "@/lib/audit";

export const runtime = "nodejs";

export const POST = handle(async () => {
  const { repo, world } = await requireWorld();
  const fresh = await resetWorld(repo, world);
  await audit(repo, `visitor:${world.id}`, "world.reset", null);
  return ok({ snapshot: await snapshotFor(repo, fresh) });
});
