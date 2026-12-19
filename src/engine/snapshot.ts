import { SERVICES, SERVICE_IDS, TICK_SECONDS, type MetricId, type ServiceId } from "@/sim/catalog";
import type { WorldRow } from "@/db/repo";
import type { Incident, IncidentStatus } from "@/agent/types";
import type { MetricPoint, ServiceStatus } from "@/sim/types";

export type PipelineStep = "monitor" | "detect" | "collect" | "analyze" | "decide" | "recover" | "verify" | "learn";

export type IncidentSummary = {
  id: string;
  serviceId: ServiceId;
  status: IncidentStatus;
  fault: string | null;
  confidence: number | null;
  detectedTick: number;
  resolvedTick: number | null;
  lastEvent: string | null;
  llm: "agree" | "disagree" | "pending" | "local" | null;
  proposed: string | null;
};

export type Snapshot = {
  worldId: string;
  kind: WorldRow["kind"];
  tick: number;
  seconds: number;
  mode: WorldRow["mode"];
  settings: WorldRow["settings"];
  services: Record<
    ServiceId,
    {
      id: ServiceId;
      name: string;
      description: string;
      status: ServiceStatus;
      modelVersion?: string;
      provider?: string;
      replicas: number;
      latest: MetricPoint | null;
      history: MetricPoint[];
      keyMetric: MetricId;
      openIncident: string | null;
    }
  >;
  pipeline: { active: PipelineStep[]; current: PipelineStep };
  incidents: IncidentSummary[];
  /** Chaos the visitor injected (shown in the UI; the agent never sees this). */
  chaos: { serviceId: ServiceId; fault: string; sinceTick: number }[];
  scheduled: { serviceId: ServiceId; fault: string; atTick: number }[];
  logs: { t: number; service: ServiceId; level: string; msg: string }[];
};

const STEP_FOR: Record<IncidentStatus, PipelineStep> = {
  detected: "detect",
  diagnosing: "analyze",
  awaiting_approval: "decide",
  recovering: "recover",
  verifying: "verify",
  resolved: "learn",
  escalated: "decide",
  rejected: "decide",
};

export function summarize(i: Incident): IncidentSummary {
  const proposed = [...i.actions].reverse().find((a) => a.status === "proposed");
  return {
    id: i.id,
    serviceId: i.serviceId,
    status: i.status,
    fault: i.finalFault,
    confidence: i.confidence,
    detectedTick: i.detectedTick,
    resolvedTick: i.resolvedTick,
    lastEvent: i.events.at(-1)?.message ?? null,
    llm: i.llmDiagnosis ? (i.llmDiagnosis.agreed ? "agree" : "disagree") : i.llmNote?.status === "pending" ? "pending" : i.llmNote ? "local" : null,
    proposed: proposed?.action ?? null,
  };
}

export function buildSnapshot(w: WorldRow, active: Incident[], recent: Incident[], historyLen = 60): Snapshot {
  const st = w.state;
  const services = {} as Snapshot["services"];
  for (const s of SERVICE_IDS) {
    const h = st.history[s];
    const open = active.find((i) => i.serviceId === s && i.status !== "resolved");
    services[s] = {
      id: s,
      name: SERVICES[s].name,
      description: SERVICES[s].description,
      status: st.services[s].status,
      modelVersion: st.services[s].modelVersion,
      provider: st.services[s].provider,
      replicas: st.services[s].replicas,
      latest: h.at(-1) ?? null,
      history: h.slice(-historyLen),
      keyMetric: SERVICES[s].keyMetric,
      openIncident: open?.id ?? null,
    };
  }
  const open = active.filter((i) => i.status !== "resolved");
  const steps = new Set<PipelineStep>(["monitor"]);
  for (const i of open) {
    const order: PipelineStep[] = ["monitor", "detect", "collect", "analyze", "decide", "recover", "verify"];
    const idx = order.indexOf(STEP_FOR[i.status]);
    order.slice(0, idx + 1).forEach((x) => steps.add(x));
  }
  if (active.some((i) => i.status === "resolved" && i.watchUntil !== null)) steps.add("learn");
  const order: PipelineStep[] = ["monitor", "detect", "collect", "analyze", "decide", "recover", "verify", "learn"];
  const current = [...order].reverse().find((x) => steps.has(x)) ?? "monitor";

  const byId = new Map<string, Incident>();
  for (const i of [...recent, ...active]) byId.set(i.id, i);
  const incidents = [...byId.values()].sort((a, b) => b.detectedTick - a.detectedTick).slice(0, 12).map(summarize);

  return {
    worldId: w.id,
    kind: w.kind,
    tick: st.tick,
    seconds: st.tick * TICK_SECONDS,
    mode: w.mode,
    settings: w.settings,
    services,
    pipeline: { active: [...steps], current },
    incidents,
    chaos: st.truth.activeFaults.map((f) => ({ serviceId: f.serviceId, fault: f.fault, sinceTick: f.startTick })),
    scheduled: st.scheduled.map((x) => ({ serviceId: x.serviceId, fault: x.fault, atTick: x.atTick })),
    logs: st.logs.slice(-20),
  };
}
