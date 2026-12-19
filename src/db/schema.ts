import { sql } from "drizzle-orm";
import {
  bigserial,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

export const worlds = pgTable("worlds", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  seed: integer("seed").notNull(),
  tick: integer("tick").notNull().default(0),
  version: integer("version").notNull().default(0),
  mode: text("mode").notNull(),
  settings: jsonb("settings").notNull(),
  state: jsonb("state").notNull(),
  llmCallsToday: integer("llm_calls_today").notNull().default(0),
  llmDay: date("llm_day"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  lastTickAt: timestamp("last_tick_at", { withTimezone: true }).notNull().default(sql`'epoch'`),
});

export const incidents = pgTable(
  "incidents",
  {
    id: uuid("id").primaryKey(),
    worldId: text("world_id").notNull().references(() => worlds.id, { onDelete: "cascade" }),
    serviceId: text("service_id").notNull(),
    status: text("status").notNull(),
    detectedTick: integer("detected_tick").notNull(),
    resolvedTick: integer("resolved_tick"),
    detection: jsonb("detection").notNull(),
    diagnosis: jsonb("diagnosis"),
    llmDiagnosis: jsonb("llm_diagnosis"),
    finalFault: text("final_fault"),
    confidence: real("confidence"),
    similarIds: uuid("similar_ids").array().notNull().default(sql`'{}'::uuid[]`),
    postmortem: text("postmortem"),
    groundTruth: text("ground_truth"),
    /** Agent bookkeeping: attempts, watchUntil, verifyStart, healthyStreak, waitingNote, llmNote, similar. */
    agent: jsonb("agent").notNull().default(sql`'{}'::jsonb`),
    search: tsvector("search").generatedAlwaysAs(
      sql`to_tsvector('english', coalesce(service_id,'') || ' ' || coalesce(final_fault,'') || ' ' || coalesce(diagnosis->>'summary',''))`,
    ),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("incidents_world_status").on(t.worldId, t.status),
    index("incidents_world_tick").on(t.worldId, t.detectedTick.desc()),
    index("incidents_search").using("gin", t.search),
  ],
);

export const incidentActions = pgTable("incident_actions", {
  id: uuid("id").primaryKey(),
  incidentId: uuid("incident_id").notNull().references(() => incidents.id, { onDelete: "cascade" }),
  attempt: integer("attempt").notNull(),
  action: text("action").notNull(),
  risk: text("risk").notNull(),
  status: text("status").notNull(),
  decidedBy: text("decided_by").notNull(),
  reason: text("reason").notNull(),
  score: real("score").notNull(),
  startedTick: integer("started_tick"),
  endedTick: integer("ended_tick"),
  verification: jsonb("verification").notNull().default(sql`'[]'::jsonb`),
});

export const incidentEvents = pgTable("incident_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  incidentId: uuid("incident_id").notNull().references(() => incidents.id, { onDelete: "cascade" }),
  tick: integer("tick").notNull(),
  step: text("step").notNull(),
  message: text("message").notNull(),
  data: jsonb("data"),
});

export const actionStats = pgTable(
  "action_stats",
  {
    faultType: text("fault_type").notNull(),
    action: text("action").notNull(),
    successes: integer("successes").notNull().default(0),
    failures: integer("failures").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.faultType, t.action] })],
);

export const llmUsage = pgTable(
  "llm_usage",
  {
    day: date("day").notNull(),
    provider: text("provider").notNull(),
    calls: integer("calls").notNull().default(0),
    errors: integer("errors").notNull().default(0),
    tokensIn: integer("tokens_in").notNull().default(0),
    tokensOut: integer("tokens_out").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.day, t.provider] })],
);

export const llmCache = pgTable("llm_cache", {
  key: text("key").primaryKey(),
  response: jsonb("response").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  count: integer("count").notNull(),
});

export const auditLog = pgTable("audit_log", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  actor: text("actor").notNull(),
  action: text("action").notNull(),
  details: jsonb("details"),
});
