import { z } from "zod";
import { SERVICE_IDS } from "@/sim/catalog";
import { summarize } from "@/engine/snapshot";
import { handle, ok } from "@/lib/http";
import { requireWorld } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Q = z.object({
  status: z.enum(["detected", "diagnosing", "awaiting_approval", "recovering", "verifying", "resolved", "escalated", "rejected"]).optional(),
  service: z.enum(SERVICE_IDS).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

export const GET = handle(async (req: Request) => {
  const url = new URL(req.url);
  const q = Q.parse(Object.fromEntries([...url.searchParams].filter(([, v]) => v !== "")));
  const { repo, world } = await requireWorld();
  const { items, total } = await repo.listIncidents(world.id, { status: q.status, serviceId: q.service, page: q.page, pageSize: 20 });
  return ok({ items: items.map(summarize), total, page: q.page, pageSize: 20, tick: world.state.tick });
});
