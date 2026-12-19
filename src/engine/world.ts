import "server-only";
import crypto from "node:crypto";
import { createWorldState } from "@/sim/simulator";
import { randomSeed } from "@/sim/rng";
import { DEFAULT_SETTINGS } from "@/agent/types";
import type { Repo, WorldKind, WorldRow } from "@/db/repo";
import { MAX_VISITOR_WORLDS, SHOWCASE_ID } from "@/db/repo";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: string | undefined | null): s is string => !!s && UUID.test(s);

export function newWorldRow(id: string, kind: WorldKind, seed = randomSeed()): WorldRow {
  const now = new Date();
  // The warm-up ticks count as real time so history timestamps stay monotonic.
  const state = createWorldState(seed, { noise: true, warmupTicks: 24 });
  return {
    id,
    kind,
    seed,
    tick: state.tick,
    version: 0,
    mode: "autonomous",
    settings: { ...DEFAULT_SETTINGS },
    state,
    llmCallsToday: 0,
    llmDay: null,
    createdAt: now,
    lastSeenAt: now,
    lastTickAt: now,
  };
}

/** Resume the visitor world from the sid cookie or create a new one (cap 300; reuse the oldest idle). */
export async function getOrCreateVisitorWorld(repo: Repo, sid: string | undefined): Promise<{ world: WorldRow; created: boolean }> {
  if (isUuid(sid)) {
    const w = await repo.getWorld(sid);
    if (w && w.kind === "visitor") {
      await repo.touchWorld(w.id);
      return { world: w, created: false };
    }
  }
  if ((await repo.countWorlds("visitor")) >= MAX_VISITOR_WORLDS) {
    const old = await repo.oldestIdleVisitor();
    if (old) await repo.deleteWorld(old);
  }
  const w = newWorldRow(crypto.randomUUID(), "visitor");
  await repo.insertWorld(w);
  return { world: w, created: true };
}

export async function resetWorld(repo: Repo, w: WorldRow): Promise<WorldRow> {
  await repo.deleteWorld(w.id);
  const fresh = newWorldRow(w.id, w.kind);
  fresh.mode = w.mode;
  fresh.settings = w.settings;
  await repo.insertWorld(fresh);
  return fresh;
}

export async function ensureShowcase(repo: Repo): Promise<WorldRow> {
  const w = await repo.getWorld(SHOWCASE_ID);
  if (w) return w;
  const s = newWorldRow(SHOWCASE_ID, "showcase", 2026);
  s.state.showcaseRandomFaults = true;
  await repo.insertWorld(s);
  return s;
}
