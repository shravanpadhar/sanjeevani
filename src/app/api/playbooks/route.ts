import { getRepo } from "@/db";
import { staticPlaybook } from "@/agent/playbook";
import { handle, ok } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  const repo = await getRepo();
  return ok({ stats: await repo.getActionStats(), playbook: staticPlaybook() });
});
