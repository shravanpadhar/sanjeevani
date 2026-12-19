import { getRepo } from "@/db";
import { ok } from "@/lib/http";
import pkg from "../../../../package.json";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  let db: "up" | "down" = "down";
  let store = "unknown";
  try {
    const repo = await getRepo();
    store = repo.kind;
    db = (await repo.ping()) ? "up" : "down";
  } catch {
    db = "down";
  }
  return ok({ ok: db === "up", db, store, version: pkg.version });
}
