import { z } from "zod";
import { resolve as doIt } from "@/engine/actions";
import { handle, ok } from "@/lib/http";
import { requireWorld } from "@/lib/session";

export const runtime = "nodejs";

export const POST = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const id = z.string().uuid().parse((await params).id);
  const { repo, world } = await requireWorld();
  return ok(await doIt(repo, world, id));
});
