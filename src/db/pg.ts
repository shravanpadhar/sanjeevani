import "server-only";
import { neon } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import type { ActionId, ServiceId } from "@/sim/catalog";
import type { ActionStat, Incident, IncidentAction, IncidentEvent, SimilarIncident } from "@/agent/types";
import { OPEN_STATUSES } from "@/agent/types";
import * as s from "./schema";
import { LLM_MARK, SHOWCASE_ID, type IncidentFilter, type LlmUsageRow, type Repo, type WorldKind, type WorldRow } from "./repo";

type DB = NeonHttpDatabase<typeof s>;
type IncRow = typeof s.incidents.$inferSelect;

type AgentJson = Pick<Incident, "attempts" | "watchUntil" | "verifyStart" | "healthyStreak" | "waitingNote" | "llmNote" | "similar">;

function toWorld(r: typeof s.worlds.$inferSelect): WorldRow {
  return {
    id: r.id,
    kind: r.kind as WorldKind,
    seed: r.seed,
    tick: r.tick,
    version: r.version,
    mode: r.mode as WorldRow["mode"],
    settings: r.settings as WorldRow["settings"],
    state: r.state as WorldRow["state"],
    llmCallsToday: r.llmCallsToday,
    llmDay: r.llmDay,
    createdAt: r.createdAt,
    lastSeenAt: r.lastSeenAt,
    lastTickAt: r.lastTickAt,
  };
}

function toIncident(r: IncRow, actions: (typeof s.incidentActions.$inferSelect)[], events: (typeof s.incidentEvents.$inferSelect)[]): Incident {
  const a = (r.agent ?? {}) as Partial<AgentJson>;
  return {
    id: r.id,
    worldId: r.worldId,
    serviceId: r.serviceId as ServiceId,
    status: r.status as Incident["status"],
    detectedTick: r.detectedTick,
    resolvedTick: r.resolvedTick,
    detection: r.detection as Incident["detection"],
    diagnosis: r.diagnosis as Incident["diagnosis"],
    llmDiagnosis: r.llmDiagnosis as Incident["llmDiagnosis"],
    llmNote: a.llmNote ?? null,
    finalFault: r.finalFault,
    confidence: r.confidence,
    similarIds: r.similarIds ?? [],
    similar: a.similar ?? [],
    postmortem: r.postmortem,
    groundTruth: r.groundTruth,
    createdAt: r.createdAt.toISOString(),
    attempts: a.attempts ?? 0,
    watchUntil: a.watchUntil ?? null,
    verifyStart: a.verifyStart ?? null,
    healthyStreak: a.healthyStreak ?? 0,
    waitingNote: a.waitingNote ?? null,
    actions: actions
      .sort((x, y) => x.attempt - y.attempt)
      .map(
        (x): IncidentAction => ({
          id: x.id,
          attempt: x.attempt,
          action: x.action as ActionId,
          risk: x.risk as IncidentAction["risk"],
          status: x.status as IncidentAction["status"],
          decidedBy: x.decidedBy as IncidentAction["decidedBy"],
          reason: x.reason,
          score: x.score,
          startedTick: x.startedTick,
          endedTick: x.endedTick,
          verification: x.verification as IncidentAction["verification"],
        }),
      ),
    events: events
      .sort((x, y) => x.id - y.id)
      .map((e): IncidentEvent => ({ id: e.id, tick: e.tick, step: e.step as IncidentEvent["step"], message: e.message, data: e.data ?? undefined })),
  };
}

export class PgRepo implements Repo {
  kind = "postgres" as const;
  db: DB;
  constructor(url: string) {
    this.db = drizzle(neon(url), { schema: s });
  }

  async ping() {
    try {
      await this.db.execute(sql`select 1`);
      return true;
    } catch {
      return false;
    }
  }

  async getWorld(id: string) {
    const r = await this.db.select().from(s.worlds).where(eq(s.worlds.id, id)).limit(1);
    return r[0] ? toWorld(r[0]) : null;
  }
  async insertWorld(w: WorldRow) {
    await this.db
      .insert(s.worlds)
      .values({
        id: w.id,
        kind: w.kind,
        seed: w.seed,
        tick: w.tick,
        version: w.version,
        mode: w.mode,
        settings: w.settings,
        state: w.state,
        llmCallsToday: 0,
        lastTickAt: w.lastTickAt,
      })
      .onConflictDoUpdate({
        target: s.worlds.id,
        set: { seed: w.seed, tick: w.tick, version: sql`${s.worlds.version} + 1`, mode: w.mode, settings: w.settings, state: w.state, lastSeenAt: new Date() },
      });
  }
  async claimTick(id: string, minMs: number) {
    // Return the previous last_tick_at so the caller can compute elapsed time.
    const rows = await this.db.execute(sql`
      with prev as (select last_tick_at from worlds where id = ${id})
      update worlds set last_tick_at = now(), last_seen_at = now()
      where id = ${id} and last_tick_at < now() - (${minMs} || ' milliseconds')::interval
      returning (select last_tick_at from prev) as prev_tick_at`);
    const row = (rows as unknown as { rows: { prev_tick_at: string }[] }).rows?.[0];
    if (!row) return null;
    const w = await this.getWorld(id);
    if (!w) return null;
    w.lastTickAt = new Date(row.prev_tick_at);
    return w;
  }
  async saveWorld(w: WorldRow, expectedVersion: number) {
    const r = await this.db
      .update(s.worlds)
      .set({ tick: w.tick, version: expectedVersion + 1, state: w.state, mode: w.mode, settings: w.settings, lastTickAt: w.lastTickAt })
      .where(and(eq(s.worlds.id, w.id), eq(s.worlds.version, expectedVersion)))
      .returning({ v: s.worlds.version });
    if (r.length) w.version = r[0].v;
    return r.length > 0;
  }
  async touchWorld(id: string) {
    await this.db.update(s.worlds).set({ lastSeenAt: new Date() }).where(eq(s.worlds.id, id));
  }
  async updateWorldSettings(id: string, mode: WorldRow["mode"], settings: WorldRow["settings"]) {
    await this.db.update(s.worlds).set({ mode, settings, version: sql`${s.worlds.version} + 1` }).where(eq(s.worlds.id, id));
  }
  async countWorlds(kind: WorldKind) {
    const r = await this.db.select({ n: sql<number>`count(*)::int` }).from(s.worlds).where(eq(s.worlds.kind, kind));
    return r[0]?.n ?? 0;
  }
  async oldestIdleVisitor() {
    const r = await this.db.select({ id: s.worlds.id }).from(s.worlds).where(eq(s.worlds.kind, "visitor")).orderBy(s.worlds.lastSeenAt).limit(1);
    return r[0]?.id ?? null;
  }
  async deleteWorld(id: string) {
    await this.db.delete(s.worlds).where(eq(s.worlds.id, id));
  }
  async bumpWorldLlm(id: string, day: string) {
    const r = await this.db.execute(sql`
      update worlds set llm_calls_today = case when llm_day = ${day}::date then llm_calls_today + 1 else 1 end,
                        llm_day = ${day}::date
      where id = ${id} returning llm_calls_today`);
    return (r as unknown as { rows: { llm_calls_today: number }[] }).rows?.[0]?.llm_calls_today ?? 0;
  }

  private async hydrate(rows: IncRow[]): Promise<Incident[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const [acts, evs] = await Promise.all([
      this.db.select().from(s.incidentActions).where(inArray(s.incidentActions.incidentId, ids)),
      this.db.select().from(s.incidentEvents).where(inArray(s.incidentEvents.incidentId, ids)),
    ]);
    return rows.map((r) => toIncident(r, acts.filter((a) => a.incidentId === r.id), evs.filter((e) => e.incidentId === r.id)));
  }

  async loadActiveIncidents(worldId: string) {
    const rows = await this.db
      .select()
      .from(s.incidents)
      .where(
        and(
          eq(s.incidents.worldId, worldId),
          sql`(${s.incidents.status} in ${[...OPEN_STATUSES, "escalated"]} or (${s.incidents.agent}->>'watchUntil') is not null)`,
        ),
      );
    return this.hydrate(rows);
  }

  async saveIncidents(list: Incident[]) {
    const dirty = list.filter((i) => i.dirty || i.isNew);
    if (!dirty.length) return;
    for (const i of dirty) {
      const agent: AgentJson = {
        attempts: i.attempts,
        watchUntil: i.watchUntil,
        verifyStart: i.verifyStart,
        healthyStreak: i.healthyStreak,
        waitingNote: i.waitingNote ?? null,
        llmNote: i.llmNote,
        similar: i.similar,
      };
      const values = {
        id: i.id,
        worldId: i.worldId,
        serviceId: i.serviceId,
        status: i.status,
        detectedTick: i.detectedTick,
        resolvedTick: i.resolvedTick,
        detection: i.detection,
        diagnosis: i.diagnosis,
        llmDiagnosis: i.llmDiagnosis,
        finalFault: i.finalFault,
        confidence: i.confidence,
        similarIds: i.similarIds,
        postmortem: i.postmortem,
        groundTruth: i.groundTruth,
        agent,
      };
      const { id: _id, worldId: _w, ...update } = values;
      void _id;
      void _w;
      const { llmDiagnosis: _ld, postmortem: _pm, agent: _ag, ...rest } = update;
      void _ld;
      void _pm;
      void _ag;
      await this.db
        .insert(s.incidents)
        .values(values)
        .onConflictDoUpdate({
          target: s.incidents.id,
          set: {
            ...rest,
            postmortem: sql`case when ${s.incidents.postmortem} like ${LLM_MARK + "%"} then ${s.incidents.postmortem} else excluded.postmortem end`,
            agent: sql`excluded.agent || jsonb_build_object('llmNote', coalesce(${s.incidents.agent}->'llmNote', excluded.agent->'llmNote'))`,
          },
        });
      for (const a of i.actions) {
        const av = {
          id: a.id,
          incidentId: i.id,
          attempt: a.attempt,
          action: a.action,
          risk: a.risk,
          status: a.status,
          decidedBy: a.decidedBy,
          reason: a.reason,
          score: a.score,
          startedTick: a.startedTick,
          endedTick: a.endedTick,
          verification: a.verification,
        };
        const { id: _a, incidentId: _b, ...aup } = av;
        void _a;
        void _b;
        await this.db.insert(s.incidentActions).values(av).onConflictDoUpdate({ target: s.incidentActions.id, set: aup });
      }
      const fresh = i.events.filter((e) => e.id === undefined);
      if (fresh.length) {
        const ins = await this.db
          .insert(s.incidentEvents)
          .values(fresh.map((e) => ({ incidentId: i.id, tick: e.tick, step: e.step, message: e.message, data: e.data ?? null })))
          .returning({ id: s.incidentEvents.id });
        fresh.forEach((e, k) => (e.id = ins[k]?.id));
      }
      i.dirty = false;
      i.isNew = false;
    }
  }

  async updateIncidentLlm(id: string, patch: { llmDiagnosis?: Incident["llmDiagnosis"]; llmNote?: Incident["llmNote"]; postmortem?: string }) {
    const set: Record<string, unknown> = {};
    if (patch.llmDiagnosis !== undefined) set.llmDiagnosis = patch.llmDiagnosis;
    if (patch.postmortem !== undefined) set.postmortem = patch.postmortem;
    if (patch.llmNote !== undefined) set.agent = sql`${s.incidents.agent} || jsonb_build_object('llmNote', ${JSON.stringify(patch.llmNote)}::jsonb)`;
    if (Object.keys(set).length) await this.db.update(s.incidents).set(set).where(eq(s.incidents.id, id));
  }

  async getIncident(worldId: string, id: string) {
    const r = await this.db.select().from(s.incidents).where(and(eq(s.incidents.id, id), eq(s.incidents.worldId, worldId))).limit(1);
    return (await this.hydrate(r))[0] ?? null;
  }
  async getIncidentsByIds(ids: string[]) {
    if (!ids.length) return [];
    return this.hydrate(await this.db.select().from(s.incidents).where(inArray(s.incidents.id, ids)));
  }
  async listIncidents(worldId: string, f: IncidentFilter) {
    const size = f.pageSize ?? 20;
    const page = Math.max(1, f.page ?? 1);
    const conds = [eq(s.incidents.worldId, worldId)];
    if (f.status) conds.push(eq(s.incidents.status, f.status));
    if (f.serviceId) conds.push(eq(s.incidents.serviceId, f.serviceId));
    const where = and(...conds);
    const [rows, cnt] = await Promise.all([
      this.db.select().from(s.incidents).where(where).orderBy(desc(s.incidents.detectedTick)).limit(size).offset((page - 1) * size),
      this.db.select({ n: sql<number>`count(*)::int` }).from(s.incidents).where(where),
    ]);
    return { items: await this.hydrate(rows), total: cnt[0]?.n ?? 0 };
  }
  async recentIncidents(worldId: string, limit: number) {
    return (await this.listIncidents(worldId, { pageSize: limit })).items;
  }
  async incidentsToday() {
    const r = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(s.incidents)
      .where(gte(s.incidents.createdAt, new Date(Date.now() - 864e5)));
    return r[0]?.n ?? 0;
  }

  async findSimilar(worldId: string, serviceId: ServiceId, queryText: string, excludeId: string): Promise<SimilarIncident[]> {
    const q = queryText.replace(/[^a-zA-Z0-9_ -]/g, " ");
    const rows = await this.db.execute(sql`
      select i.id, i.service_id, i.final_fault, i.detected_tick, i.resolved_tick,
             (select a.action from incident_actions a where a.incident_id = i.id and a.status = 'succeeded' limit 1) as resolved_by,
             ts_rank(i.search, plainto_tsquery('english', ${q})) + case when i.world_id = ${worldId} then 0.05 else 0 end as rank
      from incidents i
      where i.service_id = ${serviceId} and i.status = 'resolved' and i.id <> ${excludeId}::uuid
        and i.search @@ to_tsquery('english', ${q.split(/\s+/).filter(Boolean).join(" | ") || "x"})
      order by rank desc, i.detected_tick desc
      limit 5`);
    const list = (rows as unknown as { rows: Record<string, unknown>[] }).rows ?? [];
    return list
      .filter((r) => r.resolved_by)
      .slice(0, 3)
      .map((r) => ({
        id: String(r.id),
        serviceId: r.service_id as ServiceId,
        finalFault: (r.final_fault as string) ?? null,
        resolvedBy: (r.resolved_by as ActionId) ?? null,
        detectedTick: Number(r.detected_tick),
        mttrSeconds: r.resolved_tick !== null ? (Number(r.resolved_tick) - Number(r.detected_tick)) * 5 : null,
      }));
  }

  async getActionStats(): Promise<ActionStat[]> {
    const r = await this.db.select().from(s.actionStats);
    return r.map((x) => ({ faultType: x.faultType, action: x.action as ActionId, successes: x.successes, failures: x.failures }));
  }
  async recordOutcome(fault: string, action: ActionId, success: boolean) {
    await this.db
      .insert(s.actionStats)
      .values({ faultType: fault, action, successes: success ? 1 : 0, failures: success ? 0 : 1, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: [s.actionStats.faultType, s.actionStats.action],
        set: success
          ? { successes: sql`${s.actionStats.successes} + 1`, updatedAt: new Date() }
          : { failures: sql`${s.actionStats.failures} + 1`, updatedAt: new Date() },
      });
  }
  async resetActionStats() {
    await this.db.delete(s.actionStats);
  }

  async getLlmUsage(day: string): Promise<LlmUsageRow[]> {
    return this.db.select().from(s.llmUsage).where(eq(s.llmUsage.day, day));
  }
  async bumpLlmUsage(day: string, provider: string, d: Partial<Omit<LlmUsageRow, "day" | "provider">>) {
    await this.db
      .insert(s.llmUsage)
      .values({ day, provider, calls: d.calls ?? 0, errors: d.errors ?? 0, tokensIn: d.tokensIn ?? 0, tokensOut: d.tokensOut ?? 0 })
      .onConflictDoUpdate({
        target: [s.llmUsage.day, s.llmUsage.provider],
        set: {
          calls: sql`${s.llmUsage.calls} + ${d.calls ?? 0}`,
          errors: sql`${s.llmUsage.errors} + ${d.errors ?? 0}`,
          tokensIn: sql`${s.llmUsage.tokensIn} + ${d.tokensIn ?? 0}`,
          tokensOut: sql`${s.llmUsage.tokensOut} + ${d.tokensOut ?? 0}`,
        },
      });
  }
  async getLlmCache(key: string) {
    const r = await this.db.select().from(s.llmCache).where(eq(s.llmCache.key, key)).limit(1);
    return r[0]?.response ?? null;
  }
  async putLlmCache(key: string, response: unknown) {
    await this.db.insert(s.llmCache).values({ key, response, createdAt: new Date() }).onConflictDoUpdate({ target: s.llmCache.key, set: { response, createdAt: new Date() } });
  }

  async hitRateLimit(key: string, limit: number, windowMs: number) {
    const r = await this.db.execute(sql`
      insert into rate_limits (key, window_start, count) values (${key}, now(), 1)
      on conflict (key) do update set
        count = case when rate_limits.window_start < now() - (${windowMs} || ' milliseconds')::interval then 1 else rate_limits.count + 1 end,
        window_start = case when rate_limits.window_start < now() - (${windowMs} || ' milliseconds')::interval then now() else rate_limits.window_start end
      returning count, extract(epoch from (window_start + (${windowMs} || ' milliseconds')::interval - now())) as remaining`);
    const row = (r as unknown as { rows: { count: number; remaining: string }[] }).rows?.[0];
    if (!row) return { ok: true, retryAfterSec: 0 };
    const ok = Number(row.count) <= limit;
    return { ok, retryAfterSec: ok ? 0 : Math.max(1, Math.ceil(Number(row.remaining))) };
  }

  async audit(actor: string, action: string, details: unknown) {
    await this.db.insert(s.auditLog).values({ actor, action, details: details ?? null });
  }
  async listAudit(limit: number) {
    const r = await this.db.select().from(s.auditLog).orderBy(desc(s.auditLog.id)).limit(limit);
    return r.map((x) => ({ id: x.id, at: x.at, actor: x.actor, action: x.action, details: x.details }));
  }

  async cleanup() {
    const day = new Date(Date.now() - 864e5);
    const w = await this.db.delete(s.worlds).where(and(eq(s.worlds.kind, "visitor"), lt(s.worlds.lastSeenAt, day))).returning({ id: s.worlds.id });
    const c = await this.db.delete(s.llmCache).where(lt(s.llmCache.createdAt, new Date(Date.now() - 7 * 864e5))).returning({ k: s.llmCache.key });
    const rl = await this.db.delete(s.rateLimits).where(lt(s.rateLimits.windowStart, day)).returning({ k: s.rateLimits.key });
    const tr = await this.db.execute(sql`
      delete from incidents where world_id = ${SHOWCASE_ID} and id in (
        select id from incidents where world_id = ${SHOWCASE_ID} order by detected_tick desc offset 500)
      returning id`);
    return {
      worlds: w.length,
      cache: c.length,
      rateLimits: rl.length,
      showcaseTrimmed: (tr as unknown as { rows: unknown[] }).rows?.length ?? 0,
    };
  }
}
