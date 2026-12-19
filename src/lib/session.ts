import "server-only";
import { cookies } from "next/headers";
import { getRepo } from "@/db";
import type { Repo, WorldRow } from "@/db/repo";
import { isUuid } from "@/engine/world";
import { SID_COOKIE } from "./auth";
import { HttpError } from "./http";

/** The caller's world, from the httpOnly sid cookie (never from the request body). */
export async function requireWorld(): Promise<{ repo: Repo; world: WorldRow }> {
  const repo = await getRepo();
  const sid = (await cookies()).get(SID_COOKIE)?.value;
  if (!isUuid(sid)) throw new HttpError("NOT_FOUND", "No sandbox yet: call POST /api/world first");
  const world = await repo.getWorld(sid);
  if (!world || world.kind !== "visitor") throw new HttpError("NOT_FOUND", "Sandbox expired: reload the page to start a new one");
  return { repo, world };
}
