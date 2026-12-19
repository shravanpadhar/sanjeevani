import "server-only";
import { env } from "@/lib/env";
import { MemoryRepo } from "./memory";
import type { Repo } from "./repo";

const g = globalThis as unknown as { __sanjeevaniRepo?: Repo };

/** Postgres when DATABASE_URL is set, otherwise a process-wide in-memory store (local dev only). */
export async function getRepo(): Promise<Repo> {
  if (g.__sanjeevaniRepo) return g.__sanjeevaniRepo;
  const url = env().DATABASE_URL;
  if (url) {
    const { PgRepo } = await import("./pg");
    g.__sanjeevaniRepo = new PgRepo(url);
  } else {
    g.__sanjeevaniRepo = new MemoryRepo();
  }
  return g.__sanjeevaniRepo;
}

/** Tests inject their own repo. */
export function setRepo(r: Repo | undefined) {
  g.__sanjeevaniRepo = r;
}
