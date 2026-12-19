import "server-only";
import type { Repo } from "@/db/repo";
import { HttpError } from "./http";

export const LIMITS = {
  tick: { limit: 30, windowMs: 60_000 },
  chaos: { limit: 10, windowMs: 10 * 60_000 },
  explain: { limit: 8, windowMs: 24 * 3600_000 },
  login: { limit: 5, windowMs: 15 * 60_000 },
  world: { limit: 10, windowMs: 3600_000 },
} as const;

/** Fixed-window limiter backed by the repo (Postgres row per key). Throws 429. */
export async function rateLimit(repo: Repo, kind: keyof typeof LIMITS, id: string, message?: string) {
  const { limit, windowMs } = LIMITS[kind];
  const r = await repo.hitRateLimit(`${kind}:${id}`, limit, windowMs);
  if (!r.ok) {
    throw new HttpError("RATE_LIMITED", message ?? `Easy there, try again in ${r.retryAfterSec} s.`, r.retryAfterSec);
  }
}
