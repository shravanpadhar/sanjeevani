import { isAdmin } from "@/lib/auth";
import { handle, ok } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async () => ok({ role: (await isAdmin()) ? "admin" : "visitor" }));
