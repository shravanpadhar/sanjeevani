import { getRepo } from "@/db";
import { ensureShowcase } from "@/engine/world";
import { snapshotFor } from "@/engine/tick";
import { computeReport } from "@/engine/reports";
import { handle, ok } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  const repo = await getRepo();
  const w = await ensureShowcase(repo);
  const { items } = await repo.listIncidents(w.id, { pageSize: 200 });
  const dayTicks = (24 * 3600) / 5;
  const recent = items.filter((i) => i.detectedTick > w.state.tick - dayTicks);
  return ok({ snapshot: await snapshotFor(repo, w), stats24h: computeReport(recent), lastSeen: w.lastTickAt });
});
