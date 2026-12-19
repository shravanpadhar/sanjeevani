import { z } from "zod";
import { cookies } from "next/headers";
import { getRepo } from "@/db";
import { SHOWCASE_ID } from "@/db/repo";
import { computeReport } from "@/engine/reports";
import { SID_COOKIE } from "@/lib/auth";
import { HttpError, handle, ok } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async (req: Request) => {
  const scope = z.enum(["world", "showcase"]).default("world").parse(new URL(req.url).searchParams.get("scope") ?? undefined);
  const repo = await getRepo();
  let worldId = SHOWCASE_ID;
  if (scope === "world") {
    const sid = (await cookies()).get(SID_COOKIE)?.value;
    if (!sid || !(await repo.getWorld(sid))) throw new HttpError("NOT_FOUND", "No sandbox yet");
    worldId = sid;
  }
  const { items } = await repo.listIncidents(worldId, { pageSize: 500 });
  return ok(computeReport(items));
});
