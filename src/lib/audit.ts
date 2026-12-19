import "server-only";
import type { Repo } from "@/db/repo";

export async function audit(repo: Repo, actor: string, action: string, details?: unknown) {
  try {
    await repo.audit(actor, action, details ?? null);
  } catch (e) {
    console.error("audit failed", e instanceof Error ? e.message : e);
  }
}
