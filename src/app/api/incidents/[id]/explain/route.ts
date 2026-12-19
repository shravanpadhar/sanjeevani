import { z } from "zod";
import { HttpError, handle, ok } from "@/lib/http";
import { requireWorld } from "@/lib/session";
import { rateLimit } from "@/lib/ratelimit";
import { explain } from "@/llm/router";
import { rcaInputFor } from "@/engine/tick";

export const runtime = "nodejs";
export const maxDuration = 60;

export const POST = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const id = z.string().uuid().parse((await params).id);
  const { repo, world } = await requireWorld();
  const inc = await repo.getIncident(world.id, id);
  if (!inc) throw new HttpError("NOT_FOUND", "Incident not found");
  if (inc.llmDiagnosis) return ok({ llmDiagnosis: inc.llmDiagnosis, llmNote: inc.llmNote, cached: true });
  await rateLimit(repo, "explain", world.id, "This sandbox used its 8 AI explanations for today.");
  const r = await explain({ repo }, world.id, inc, rcaInputFor(world, inc));
  if (r.ok) {
    await repo.updateIncidentLlm(id, { llmDiagnosis: r.diagnosis, llmNote: { status: "done" } });
    return ok({ llmDiagnosis: r.diagnosis, llmNote: { status: "done" } });
  }
  await repo.updateIncidentLlm(id, { llmNote: r.note });
  return ok({ llmDiagnosis: null, llmNote: r.note });
});
