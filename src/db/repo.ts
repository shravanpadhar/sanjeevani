import type { ServiceId } from "@/sim/catalog";
import type { WorldState } from "@/sim/types";
import type { AgentStore } from "@/agent/orchestrator";
import type { ActionStat, AgentSettings, Incident, IncidentStatus, Mode } from "@/agent/types";

export type WorldKind = "visitor" | "showcase";

export type WorldRow = {
  id: string;
  kind: WorldKind;
  seed: number;
  tick: number;
  version: number;
  mode: Mode;
  settings: AgentSettings;
  state: WorldState;
  llmCallsToday: number;
  llmDay: string | null;
  createdAt: Date;
  lastSeenAt: Date;
  lastTickAt: Date;
};

export type LlmUsageRow = {
  day: string;
  provider: string;
  calls: number;
  errors: number;
  tokensIn: number;
  tokensOut: number;
};

export type IncidentFilter = { status?: IncidentStatus; serviceId?: ServiceId; page?: number; pageSize?: number };

export type AuditRow = { id: number; at: Date; actor: string; action: string; details: unknown };

export interface Repo extends AgentStore {
  kind: "postgres" | "memory";
  ping(): Promise<boolean>;

  getWorld(id: string): Promise<WorldRow | null>;
  insertWorld(w: WorldRow): Promise<void>;
  /** Atomically claim the tick lock if the last tick is older than `minMs`. Returns the row as it was before the claim. */
  claimTick(id: string, minMs: number): Promise<WorldRow | null>;
  /** Save with optimistic concurrency. Returns false if the version moved. */
  saveWorld(w: WorldRow, expectedVersion: number): Promise<boolean>;
  touchWorld(id: string): Promise<void>;
  updateWorldSettings(id: string, mode: Mode, settings: AgentSettings): Promise<void>;
  countWorlds(kind: WorldKind): Promise<number>;
  oldestIdleVisitor(): Promise<string | null>;
  deleteWorld(id: string): Promise<void>;
  bumpWorldLlm(id: string, day: string): Promise<number>;

  loadActiveIncidents(worldId: string): Promise<Incident[]>;
  /** Upsert incidents. Never overwrites llmDiagnosis/llmNote, nor an LLM-written postmortem. */
  saveIncidents(list: Incident[]): Promise<void>;
  /** Written by background LLM jobs only. */
  updateIncidentLlm(id: string, patch: { llmDiagnosis?: Incident["llmDiagnosis"]; llmNote?: Incident["llmNote"]; postmortem?: string }): Promise<void>;
  getIncident(worldId: string, id: string): Promise<Incident | null>;
  getIncidentsByIds(ids: string[]): Promise<Incident[]>;
  listIncidents(worldId: string, f: IncidentFilter): Promise<{ items: Incident[]; total: number }>;
  recentIncidents(worldId: string, limit: number): Promise<Incident[]>;
  incidentsToday(): Promise<number>;

  getActionStats(): Promise<ActionStat[]>;
  resetActionStats(): Promise<void>;

  getLlmUsage(day: string): Promise<LlmUsageRow[]>;
  bumpLlmUsage(day: string, provider: string, d: Partial<Omit<LlmUsageRow, "day" | "provider">>): Promise<void>;
  getLlmCache(key: string): Promise<unknown | null>;
  putLlmCache(key: string, response: unknown): Promise<void>;

  hitRateLimit(key: string, limit: number, windowMs: number): Promise<{ ok: boolean; retryAfterSec: number }>;

  audit(actor: string, action: string, details: unknown): Promise<void>;
  listAudit(limit: number): Promise<AuditRow[]>;

  cleanup(): Promise<{ worlds: number; cache: number; rateLimits: number; showcaseTrimmed: number }>;
}

export const MAX_VISITOR_WORLDS = 300;
export const SHOWCASE_ID = "showcase";

/** Prefix of a postmortem written by the LLM (kept when the agent re-saves). */
export const LLM_MARK = "<!--llm-->";
