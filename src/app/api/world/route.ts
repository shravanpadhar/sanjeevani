import { cookies } from "next/headers";
import { getRepo } from "@/db";
import { getOrCreateVisitorWorld } from "@/engine/world";
import { snapshotFor } from "@/engine/tick";
import { SID_COOKIE, sidCookieOptions } from "@/lib/auth";
import { clientIp, handle, ok } from "@/lib/http";
import { rateLimit } from "@/lib/ratelimit";
import { audit } from "@/lib/audit";

export const runtime = "nodejs";

export const POST = handle(async (req: Request) => {
  const repo = await getRepo();
  const jar = await cookies();
  const sid = jar.get(SID_COOKIE)?.value;
  const existing = sid ? await repo.getWorld(sid) : null;
  if (!existing) await rateLimit(repo, "world", clientIp(req), "Too many new sandboxes from your network; try again later.");
  const { world, created } = await getOrCreateVisitorWorld(repo, sid);
  if (created) {
    jar.set(SID_COOKIE, world.id, sidCookieOptions());
    await audit(repo, `visitor:${world.id}`, "world.create", null);
  }
  return ok({ created, snapshot: await snapshotFor(repo, world) });
});
