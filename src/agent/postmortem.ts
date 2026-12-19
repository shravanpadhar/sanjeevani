import { ACTIONS, FAULTS, SERVICES, TICK_SECONDS, type FaultId } from "@/sim/catalog";
import type { Incident } from "./types";

/** Offline, template-based blameless postmortem (used when the LLM is unavailable). */
export function templatePostmortem(inc: Incident): string {
  const svc = SERVICES[inc.serviceId].name;
  const fault = inc.finalFault && inc.finalFault in FAULTS ? FAULTS[inc.finalFault as FaultId].label : "Unknown fault";
  const dur = inc.resolvedTick !== null ? (inc.resolvedTick - inc.detectedTick) * TICK_SECONDS : null;
  const tried = inc.actions.filter((a) => a.status === "succeeded" || a.status === "failed");
  const winner = tried.find((a) => a.status === "succeeded");
  const failed = tried.filter((a) => a.status === "failed");
  const rules = inc.detection.rules.map((r) => r.label).join(", ") || "anomaly score only";
  const lines = [
    `### Summary`,
    `${svc} was ${inc.status === "escalated" ? "escalated to a human" : "recovered automatically"} after a ${fault.toLowerCase()}.`,
    ``,
    `### Impact`,
    dur !== null ? `Degraded for about ${dur} s (detection to recovery).` : `Service degraded until a human stepped in.`,
    ``,
    `### Root cause`,
    `Local diagnosis: ${fault} (${Math.round((inc.confidence ?? 0) * 100)}% confidence). Signals: ${rules}.`,
    ``,
    `### What the agent did`,
    tried.length
      ? tried.map((a) => `- Attempt ${a.attempt}: ${ACTIONS[a.action].label} → ${a.status}`).join("\n")
      : `- No automatic action was taken.`,
    ``,
    `### Why it worked`,
    winner
      ? `${ACTIONS[winner.action].label} addressed the cause; the service passed ${winner.verification.filter((v) => v.healthy).length} healthy verification probes in a row.`
      : `It did not: ${failed.length} attempt(s) failed verification, so the incident was escalated.`,
    ``,
    `### Follow-ups`,
    `- Review the playbook ranking for ${fault.toLowerCase()} on ${svc}.`,
    `- Add an alert on the leading metric so detection happens earlier.`,
  ];
  return lines.join("\n");
}
