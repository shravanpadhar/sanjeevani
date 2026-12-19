import { after } from "next/server";
import { tickWorld } from "@/engine/tick";
import { runLlmJobs } from "@/engine/llm-jobs";
import { HttpError, handle, ok } from "@/lib/http";
import { requireWorld } from "@/lib/session";
import { rateLimit } from "@/lib/ratelimit";

export const runtime = "nodejs";
export const maxDuration = 60;

export const POST = handle(async () => {
  const { repo, world } = await requireWorld();
  await rateLimit(repo, "tick", world.id);
  const r = await tickWorld(repo, world.id);
  if (!r) throw new HttpError("NOT_FOUND", "Sandbox not found");
  if (r.jobs.length) after(() => runLlmJobs(repo, world.id, r.jobs));
  return ok({ stepped: r.stepped, snapshot: r.snapshot });
});
