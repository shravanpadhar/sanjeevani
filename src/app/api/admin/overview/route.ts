import { getRepo } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { handle, ok } from "@/lib/http";
import { env } from "@/lib/env";
import { llmStatus, today } from "@/llm/router";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  await requireAdmin();
  const repo = await getRepo();
  const [visitors, showcase, usage, incidents, auditRows] = await Promise.all([
    repo.countWorlds("visitor"),
    repo.countWorlds("showcase"),
    repo.getLlmUsage(today()),
    repo.incidentsToday(),
    repo.listAudit(50),
  ]);
  return ok({
    store: repo.kind,
    worlds: { visitors, showcase },
    llm: { budget: env().LLM_DAILY_BUDGET, usage, providers: llmStatus() },
    incidentsToday: incidents,
    errorsToday: usage.reduce((a, u) => a + u.errors, 0),
    audit: auditRows,
  });
});
