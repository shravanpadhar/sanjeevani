import { z } from "zod";
import { handle, ok, readJson } from "@/lib/http";
import { requireWorld } from "@/lib/session";
import { audit } from "@/lib/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  mode: z.enum(["autonomous", "supervised", "observe"]),
  settings: z.object({
    minConfidence: z.number().min(0.5).max(0.95),
    maxAttempts: z.number().int().min(1).max(5),
    verifyTicks: z.number().int().min(2).max(5),
    verifyTimeout: z.number().int().min(6).max(20),
    cooldownTicks: z.number().int().min(3).max(20),
    maxConcurrent: z.number().int().min(1).max(3),
    learning: z.boolean().default(true),
    useRetrieval: z.boolean().default(true),
  }),
});

export const GET = handle(async () => {
  const { world } = await requireWorld();
  return ok({ mode: world.mode, settings: world.settings });
});

export const PUT = handle(async (req: Request) => {
  const body = Body.parse(await readJson(req));
  const { repo, world } = await requireWorld();
  await repo.updateWorldSettings(world.id, body.mode, body.settings);
  await audit(repo, `visitor:${world.id}`, "agent.settings", body);
  return ok(body);
});
