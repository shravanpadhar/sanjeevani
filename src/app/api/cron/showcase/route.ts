import { getRepo } from "@/db";
import { checkCron } from "@/lib/auth";
import { handle, ok } from "@/lib/http";
import { runShowcase } from "@/engine/showcase";

export const runtime = "nodejs";
export const maxDuration = 60;

export const POST = handle(async (req: Request) => {
  checkCron(req);
  const repo = await getRepo();
  return ok(await runShowcase(repo));
});
