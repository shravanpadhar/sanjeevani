import { clearAdminCookie, requireAdmin } from "@/lib/auth";
import { handle, ok } from "@/lib/http";

export const runtime = "nodejs";

export const POST = handle(async () => {
  await requireAdmin();
  await clearAdminCookie();
  return ok({ role: "visitor" });
});
