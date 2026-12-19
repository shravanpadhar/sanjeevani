import { z } from "zod";
import { HttpError, handle, ok } from "@/lib/http";
import { requireWorld } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const id = z.string().uuid().parse((await params).id);
  const { repo, world } = await requireWorld();
  const inc = await repo.getIncident(world.id, id);
  if (!inc) throw new HttpError("NOT_FOUND", "Incident not found");
  const similar = inc.similar.length ? inc.similar : [];
  const { groundTruth, ...rest } = inc;
  const closed = inc.status === "resolved" || inc.status === "escalated";
  return ok({ incident: { ...rest, groundTruth: closed ? groundTruth : null }, similar, tick: world.state.tick });
});
