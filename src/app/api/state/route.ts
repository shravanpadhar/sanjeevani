import { snapshotFor } from "@/engine/tick";
import { handle, ok } from "@/lib/http";
import { requireWorld } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  const { repo, world } = await requireWorld();
  return ok({ snapshot: await snapshotFor(repo, world) });
});
