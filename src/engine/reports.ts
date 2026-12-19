import { TICK_SECONDS } from "@/sim/catalog";
import type { Incident } from "@/agent/types";

export type Report = {
  incidents: number;
  resolved: number;
  escalated: number;
  open: number;
  successRate: number | null;
  mttdSeconds: number | null;
  mttrSeconds: number | null;
  firstActionSuccess: number | null;
  llmAgreement: number | null;
  byAction: { action: string; succeeded: number; failed: number }[];
  mttrTrend: { tick: number; mttr: number }[];
};

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function computeReport(items: Incident[]): Report {
  const resolved = items.filter((i) => i.status === "resolved" && i.resolvedTick !== null);
  const escalated = items.filter((i) => i.status === "escalated");
  const closed = resolved.length + escalated.length;
  const acted = items.filter((i) => i.actions.some((a) => a.status === "succeeded" || a.status === "failed"));
  const firstOk = acted.filter((i) => i.actions.find((a) => a.status === "succeeded" || a.status === "failed")?.status === "succeeded");
  const withLlm = items.filter((i) => i.llmDiagnosis);
  const byAction = new Map<string, { succeeded: number; failed: number }>();
  for (const i of items)
    for (const a of i.actions) {
      if (a.status !== "succeeded" && a.status !== "failed") continue;
      const e = byAction.get(a.action) ?? { succeeded: 0, failed: 0 };
      e[a.status] += 1;
      byAction.set(a.action, e);
    }
  return {
    incidents: items.length,
    resolved: resolved.length,
    escalated: escalated.length,
    open: items.length - closed,
    successRate: closed ? resolved.length / closed : null,
    mttdSeconds: mean(items.map((i) => (i.detectedTick - i.detection.firstRawTick + 1) * TICK_SECONDS)),
    mttrSeconds: mean(resolved.map((i) => ((i.resolvedTick ?? 0) - i.detectedTick) * TICK_SECONDS)),
    firstActionSuccess: acted.length ? firstOk.length / acted.length : null,
    llmAgreement: withLlm.length ? withLlm.filter((i) => i.llmDiagnosis?.agreed).length / withLlm.length : null,
    byAction: [...byAction.entries()].map(([action, v]) => ({ action, ...v })).sort((a, b) => b.succeeded + b.failed - (a.succeeded + a.failed)),
    mttrTrend: resolved
      .sort((a, b) => a.detectedTick - b.detectedTick)
      .slice(-30)
      .map((i) => ({ tick: i.detectedTick, mttr: ((i.resolvedTick ?? 0) - i.detectedTick) * TICK_SECONDS })),
  };
}

const esc = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s; // CSV injection guard
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function incidentsCsv(items: Incident[]): string {
  const head = ["id", "service", "status", "fault", "confidence", "detected_s", "resolved_s", "mttr_s", "attempts", "actions", "llm_fault", "llm_agreed"];
  const rows = items.map((i) => [
    i.id,
    i.serviceId,
    i.status,
    i.finalFault,
    i.confidence?.toFixed(3),
    i.detectedTick * TICK_SECONDS,
    i.resolvedTick !== null ? i.resolvedTick * TICK_SECONDS : "",
    i.resolvedTick !== null ? (i.resolvedTick - i.detectedTick) * TICK_SECONDS : "",
    i.attempts,
    i.actions.filter((a) => a.status !== "proposed").map((a) => `${a.action}:${a.status}`).join(" "),
    i.llmDiagnosis?.fault ?? "",
    i.llmDiagnosis ? String(i.llmDiagnosis.agreed) : "",
  ]);
  return [head, ...rows].map((r) => r.map(esc).join(",")).join("\n") + "\n";
}
