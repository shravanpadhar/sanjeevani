import { getRepo } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { handle, ok } from "@/lib/http";
import { audit } from "@/lib/audit";

export const runtime = "nodejs";

export const POST = handle(async () => {
  await requireAdmin();
  const repo = await getRepo();
  await repo.resetActionStats();
  await audit(repo, "admin", "admin.reset_learning", null);
  return ok({ reset: true });
});
