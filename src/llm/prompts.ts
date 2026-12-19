import "server-only";
import fs from "node:fs";
import path from "node:path";
import { ACTION_IDS, FAULT_IDS, SERVICES, metricSpec, type ServiceId } from "@/sim/catalog";
import type { MetricPoint, LogLine } from "@/sim/types";
import type { RuleHit } from "@/agent/types";

export const PROMPT_VERSION = "rca-v1";

const cache = new Map<string, string>();
function load(name: string): string {
  const c = cache.get(name);
  if (c) return c;
  const text = fs.readFileSync(path.join(process.cwd(), "src", "llm", "prompts", name), "utf8");
  cache.set(name, text);
  return text;
}

function fill(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(/\{\{([A-Z0-9_]+)\}\}/g, (_, k: string) => vars[k] ?? "");
}

export type RcaInput = {
  serviceId: ServiceId;
  rules: RuleHit[];
  anomaly: number;
  threshold: number;
  history: MetricPoint[];
  logs: LogLine[];
  changes: { t: number; what: string }[];
  top3: { fault: string; p: number }[];
};

/** Strip anything that could look like markup/instructions from log text (it is data). */
const clean = (s: string) => s.replace(/[<>{}`]/g, " ").slice(0, 200);

export function rcaMessages(input: RcaInput) {
  const def = SERVICES[input.serviceId];
  const metrics = def.metrics;
  const ranges = metrics
    .map((m) => {
      const s = metricSpec(input.serviceId, m);
      return `${m} ${s.lo}–${s.hi}`;
    })
    .join("; ");
  const rows = input.history.slice(-12).map((p) => `t=${p.t * 5}s ` + metrics.map((m) => `${m}=${p[m] ?? "?"}`).join(" "));
  const system = fill(load("rca.system.md"), { FAULT_IDS: FAULT_IDS.join(", "), ACTION_IDS: ACTION_IDS.join(", ") });
  const user = fill(load("rca.user.md"), {
    SERVICE_ID: input.serviceId,
    SERVICE_DESCRIPTION: def.description,
    NORMAL_RANGES: ranges,
    RULES: input.rules.map((r) => `${r.id} (${r.detail})`).join("; ") || "none",
    ANOMALY_SCORE: input.anomaly.toFixed(3),
    THRESHOLD: input.threshold.toFixed(3),
    METRIC_TABLE: rows.join("\n"),
    LOGS: input.logs.slice(-8).map((l) => `[${l.level}] ${clean(l.msg)}`).join("\n") || "none",
    CHANGES: input.changes.slice(-3).map((c) => `${clean(c.what)} at t=${c.t * 5}s`).join("; ") || "none",
    LOCAL_TOP3: input.top3.map((t) => `${t.fault} ${(t.p * 100).toFixed(0)}%`).join(", "),
  });
  return [
    { role: "system" as const, content: system },
    { role: "user" as const, content: user },
  ];
}

export function postmortemMessages(incidentJson: unknown) {
  return [
    { role: "system" as const, content: load("postmortem.system.md") },
    { role: "user" as const, content: JSON.stringify(incidentJson) },
  ];
}
