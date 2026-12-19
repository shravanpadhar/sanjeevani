/**
 * In-memory Repo. Used by tests, the benchmark and local development when
 * DATABASE_URL is not set. Same behaviour as the Postgres repo.
 */
import type { ActionId, ServiceId } from "@/sim/catalog";
import type { ActionStat, Incident, SimilarIncident } from "@/agent/types";
import { OPEN_STATUSES } from "@/agent/types";
import { tokens } from "@/agent/retrieve";
import { LLM_MARK, SHOWCASE_ID, type AuditRow, type IncidentFilter, type LlmUsageRow, type Repo, type WorldKind, type WorldRow } from "./repo";

const clone = <T>(x: T): T => structuredClone(x);

function stripFlags(i: Incident): Incident {
  const c = clone(i);
  delete c.dirty;
  delete c.isNew;
  return c;
}

export function resolvedBy(inc: Incident): ActionId | null {
  return inc.actions.find((a) => a.status === "succeeded")?.action ?? null;
}

export class MemoryRepo implements Repo {
  kind = "memory" as const;
  worlds = new Map<string, WorldRow>();
  incidents = new Map<string, Incident>();
  stats = new Map<string, ActionStat>();
  usage = new Map<string, LlmUsageRow>();
  cache = new Map<string, { response: unknown; at: number }>();
  limits = new Map<string, { windowStart: number; count: number }>();
  auditLog: AuditRow[] = [];
  private eventSeq = 1;
  /** Clock override for tests. */
  now: () => number = () => Date.now();

  async ping() {
    return true;
  }

  async getWorld(id: string) {
    const w = this.worlds.get(id);
    return w ? clone(w) : null;
  }
  async insertWorld(w: WorldRow) {
    this.worlds.set(w.id, clone(w));
  }
  async claimTick(id: string, minMs: number) {
    const w = this.worlds.get(id);
    if (!w) return null;
    const now = this.now();
    if (now - w.lastTickAt.getTime() < minMs) return null;
    const before = clone(w);
    w.lastTickAt = new Date(now);
    w.lastSeenAt = new Date(now);
    return before;
  }
  async saveWorld(w: WorldRow, expectedVersion: number) {
    const cur = this.worlds.get(w.id);
    if (!cur || cur.version !== expectedVersion) return false;
    const next = clone(w);
    next.version = expectedVersion + 1;
    this.worlds.set(w.id, next);
    w.version = next.version;
    return true;
  }
  async touchWorld(id: string) {
    const w = this.worlds.get(id);
    if (w) w.lastSeenAt = new Date(this.now());
  }
  async updateWorldSettings(id: string, mode: WorldRow["mode"], settings: WorldRow["settings"]) {
    const w = this.worlds.get(id);
    if (w) {
      w.mode = mode;
      w.settings = clone(settings);
      w.version += 1;
    }
  }
  async countWorlds(kind: WorldKind) {
    return [...this.worlds.values()].filter((w) => w.kind === kind).length;
  }
  async oldestIdleVisitor() {
    const v = [...this.worlds.values()].filter((w) => w.kind === "visitor").sort((a, b) => a.lastSeenAt.getTime() - b.lastSeenAt.getTime());
    return v[0]?.id ?? null;
  }
  async deleteWorld(id: string) {
    this.worlds.delete(id);
    for (const [k, i] of this.incidents) if (i.worldId === id) this.incidents.delete(k);
  }
  async bumpWorldLlm(id: string, day: string) {
    const w = this.worlds.get(id);
    if (!w) return 0;
    if (w.llmDay !== day) {
      w.llmDay = day;
      w.llmCallsToday = 0;
    }
    w.llmCallsToday += 1;
    return w.llmCallsToday;
  }

  async loadActiveIncidents(worldId: string) {
    return [...this.incidents.values()]
      .filter((i) => i.worldId === worldId && (OPEN_STATUSES.includes(i.status) || i.status === "escalated" || i.watchUntil !== null))
      .map(stripFlags);
  }
  async saveIncidents(list: Incident[]) {
    for (const i of list) {
      if (!i.dirty && !i.isNew) continue;
      for (const e of i.events) if (e.id === undefined) e.id = this.eventSeq++;
      if (!i.createdAt) i.createdAt = new Date(this.now()).toISOString();
      const prev = this.incidents.get(i.id);
      const next = stripFlags(i);
      if (prev) {
        next.llmDiagnosis = prev.llmDiagnosis ?? next.llmDiagnosis;
        next.llmNote = prev.llmNote ?? next.llmNote;
        if (prev.postmortem?.startsWith(LLM_MARK)) next.postmortem = prev.postmortem;
      }
      this.incidents.set(i.id, next);
      i.dirty = false;
      i.isNew = false;
    }
  }
  async updateIncidentLlm(id: string, patch: { llmDiagnosis?: Incident["llmDiagnosis"]; llmNote?: Incident["llmNote"]; postmortem?: string }) {
    const i = this.incidents.get(id);
    if (!i) return;
    if (patch.llmDiagnosis !== undefined) i.llmDiagnosis = clone(patch.llmDiagnosis);
    if (patch.llmNote !== undefined) i.llmNote = clone(patch.llmNote);
    if (patch.postmortem !== undefined) i.postmortem = patch.postmortem;
  }
  async getIncident(worldId: string, id: string) {
    const i = this.incidents.get(id);
    return i && i.worldId === worldId ? stripFlags(i) : null;
  }
  async getIncidentsByIds(ids: string[]) {
    return ids.map((id) => this.incidents.get(id)).filter((x): x is Incident => !!x).map(stripFlags);
  }
  async listIncidents(worldId: string, f: IncidentFilter) {
    const size = f.pageSize ?? 20;
    const page = Math.max(1, f.page ?? 1);
    const all = [...this.incidents.values()]
      .filter((i) => i.worldId === worldId)
      .filter((i) => !f.status || i.status === f.status)
      .filter((i) => !f.serviceId || i.serviceId === f.serviceId)
      .sort((a, b) => b.detectedTick - a.detectedTick);
    return { items: all.slice((page - 1) * size, page * size).map(stripFlags), total: all.length };
  }
  async recentIncidents(worldId: string, limit: number) {
    return (await this.listIncidents(worldId, { pageSize: limit })).items;
  }
  async incidentsToday() {
    const since = this.now() - 24 * 3600 * 1000;
    return [...this.incidents.values()].filter((i) => i.createdAt && Date.parse(i.createdAt) > since).length;
  }

  async findSimilar(worldId: string, serviceId: ServiceId, queryText: string, excludeId: string): Promise<SimilarIncident[]> {
    const q = tokens(queryText);
    const scored = [...this.incidents.values()]
      .filter((i) => i.serviceId === serviceId && i.status === "resolved" && i.id !== excludeId && resolvedBy(i))
      .map((i) => {
        const doc = tokens(`${i.serviceId} ${i.finalFault ?? ""} ${i.diagnosis?.summary ?? ""}`);
        let overlap = 0;
        for (const t of q) if (doc.has(t)) overlap++;
        return { i, score: overlap + (i.worldId === worldId ? 0.5 : 0) };
      })
      .filter((x) => x.score > 1)
      .sort((a, b) => b.score - a.score || b.i.detectedTick - a.i.detectedTick)
      .slice(0, 3);
    return scored.map(({ i }) => ({
      id: i.id,
      serviceId: i.serviceId,
      finalFault: i.finalFault,
      resolvedBy: resolvedBy(i),
      detectedTick: i.detectedTick,
      mttrSeconds: i.resolvedTick !== null ? (i.resolvedTick - i.detectedTick) * 5 : null,
    }));
  }

  async getActionStats() {
    return [...this.stats.values()].map(clone);
  }
  async recordOutcome(fault: string, action: ActionId, success: boolean) {
    const k = `${fault}|${action}`;
    const s = this.stats.get(k) ?? { faultType: fault, action, successes: 0, failures: 0 };
    if (success) s.successes += 1;
    else s.failures += 1;
    this.stats.set(k, s);
  }
  async resetActionStats() {
    this.stats.clear();
  }

  async getLlmUsage(day: string) {
    return [...this.usage.values()].filter((u) => u.day === day).map(clone);
  }
  async bumpLlmUsage(day: string, provider: string, d: Partial<Omit<LlmUsageRow, "day" | "provider">>) {
    const k = `${day}|${provider}`;
    const u = this.usage.get(k) ?? { day, provider, calls: 0, errors: 0, tokensIn: 0, tokensOut: 0 };
    u.calls += d.calls ?? 0;
    u.errors += d.errors ?? 0;
    u.tokensIn += d.tokensIn ?? 0;
    u.tokensOut += d.tokensOut ?? 0;
    this.usage.set(k, u);
  }
  async getLlmCache(key: string) {
    const c = this.cache.get(key);
    if (!c || this.now() - c.at > 7 * 24 * 3600 * 1000) return null;
    return clone(c.response);
  }
  async putLlmCache(key: string, response: unknown) {
    this.cache.set(key, { response: clone(response), at: this.now() });
  }

  async hitRateLimit(key: string, limit: number, windowMs: number) {
    const now = this.now();
    const e = this.limits.get(key);
    if (!e || now - e.windowStart >= windowMs) {
      this.limits.set(key, { windowStart: now, count: 1 });
      return { ok: true, retryAfterSec: 0 };
    }
    if (e.count >= limit) {
      return { ok: false, retryAfterSec: Math.max(1, Math.ceil((e.windowStart + windowMs - now) / 1000)) };
    }
    e.count += 1;
    return { ok: true, retryAfterSec: 0 };
  }

  async audit(actor: string, action: string, details: unknown) {
    this.auditLog.push({ id: this.auditLog.length + 1, at: new Date(this.now()), actor, action, details });
    if (this.auditLog.length > 1000) this.auditLog.shift();
  }
  async listAudit(limit: number) {
    return this.auditLog.slice(-limit).reverse();
  }

  async cleanup() {
    const now = this.now();
    let worlds = 0, cache = 0, rateLimits = 0, showcaseTrimmed = 0;
    for (const w of [...this.worlds.values()]) {
      if (w.kind === "visitor" && now - w.lastSeenAt.getTime() > 24 * 3600 * 1000) {
        await this.deleteWorld(w.id);
        worlds++;
      }
    }
    for (const [k, c] of this.cache) if (now - c.at > 7 * 24 * 3600 * 1000) { this.cache.delete(k); cache++; }
    for (const [k, l] of this.limits) if (now - l.windowStart > 24 * 3600 * 1000) { this.limits.delete(k); rateLimits++; }
    const sc = [...this.incidents.values()].filter((i) => i.worldId === SHOWCASE_ID).sort((a, b) => b.detectedTick - a.detectedTick);
    for (const i of sc.slice(500)) { this.incidents.delete(i.id); showcaseTrimmed++; }
    return { worlds, cache, rateLimits, showcaseTrimmed };
  }
}
