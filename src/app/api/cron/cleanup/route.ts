import { getRepo } from "@/db";
import { checkCron } from "@/lib/auth";
import { handle, ok } from "@/lib/http";
import { audit } from "@/lib/audit";

export const runtime = "nodejs";

export const GET = handle(async (req: Request) => {
  checkCron(req);
  const repo = await getRepo();
  const r = await repo.cleanup();
  await audit(repo, "system", "cron.cleanup", r);
  return ok(r);
});
