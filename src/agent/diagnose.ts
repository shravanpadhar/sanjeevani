import { FAULTS, SERVICES, faultsForService, type FaultId, type ServiceId } from "@/sim/catalog";
import { featureDeviations } from "@/ml/features";
import type { ModelBundle } from "@/ml/models";
import type { Diagnosis, Evidence, Observation, ServiceDetection } from "./types";

const RECENT_CHANGE_TICKS = 30;

function fmt(name: string, v: number): string {
  const fraction = name.endsWith("_rate") || (name.endsWith("_pct") && !name.startsWith("cpu") && !name.startsWith("mem"));
  if (fraction) {
    return `${(v * 100).toFixed(1)}%`;
  }
  if (Math.abs(v) >= 100) return v.toFixed(0);
  if (Math.abs(v) >= 1) return v.toFixed(1);
  return v.toFixed(3);
}

/** Recent visible deploys on the service (not ground truth: operators see deploy logs). */
export function recentDeploy(obs: Observation, service: ServiceId) {
  const svc = obs.services[service];
  return svc.changes
    .filter((c) => obs.tick - c.t <= RECENT_CHANGE_TICKS)
    .filter((c) => c.what.startsWith("model_version") && !c.what.includes("rollback") && !c.what.includes("retrained"))
    .pop();
}

/**
 * Local diagnosis:
 * p_final = normalize(0.6 · p_classifier + 0.4 · rule_vote)
 */
export function diagnose(
  obs: Observation,
  det: ServiceDetection,
  models: ModelBundle,
  opts: { useClassifier?: boolean } = {},
): Diagnosis {
  const service = det.serviceId;
  const faults = faultsForService(service);
  const useClf = opts.useClassifier ?? true;

  const pClf: Partial<Record<FaultId, number>> = useClf
    ? models.services[service].classify(det.features)
    : Object.fromEntries(faults.map((f) => [f, 1 / faults.length]));

  const vote: Partial<Record<FaultId, number>> = {};
  let votes = 0;
  for (const r of det.rules) {
    const fs = r.faults.filter((f) => faults.includes(f));
    for (const f of fs) vote[f] = (vote[f] ?? 0) + 1 / fs.length;
    if (fs.length) votes += 1;
  }
  const deploy = recentDeploy(obs, service);
  if (deploy && faults.includes("bad_deploy")) {
    vote.bad_deploy = (vote.bad_deploy ?? 0) + 1;
    votes += 1;
  }
  const raw: Partial<Record<FaultId, number>> = {};
  for (const f of faults) {
    const rv = votes > 0 ? (vote[f] ?? 0) / votes : 0;
    if (useClf) raw[f] = votes > 0 ? 0.6 * (pClf[f] ?? 0) + 0.4 * rv : pClf[f] ?? 0;
    // Rules-only ablation: the rule votes are the distribution (lightly smoothed).
    else raw[f] = votes > 0 ? 0.9 * rv + 0.1 / faults.length : 1 / faults.length;
  }
  const sum = Object.values(raw).reduce((a, b) => a + (b ?? 0), 0) || 1;
  const probs: Partial<Record<FaultId, number>> = {};
  for (const f of faults) probs[f] = Math.round(((raw[f] ?? 0) / sum) * 1e4) / 1e4;

  const ranked = faults.map((f) => ({ fault: f, p: probs[f] ?? 0 })).sort((a, b) => b.p - a.p);
  const top = ranked[0];

  const evidence: Evidence[] = [];
  for (const r of det.rules) evidence.push({ kind: "rule", text: `${r.label}: ${r.detail}` });
  const devs = featureDeviations(service, det.features).slice(0, 4);
  for (const d of devs) evidence.push({ kind: "feature", text: `${d.name} = ${fmt(d.name, d.value)} (z ${d.z >= 0 ? "+" : ""}${d.z.toFixed(1)})` });
  if (deploy) evidence.push({ kind: "change", text: `${deploy.what} at t=${deploy.t * 5}s` });
  const logs = obs.logs.filter((l) => l.service === service).slice(-5);
  for (const l of logs) evidence.push({ kind: "log", text: `[${l.level}] ${l.msg}` });

  const label = FAULTS[top.fault].label.toLowerCase();
  const strongest = devs[0] ? `${devs[0].name} is ${Math.abs(devs[0].z).toFixed(1)}σ ${devs[0].z >= 0 ? "above" : "below"} normal` : "metrics deviate";
  const summary = `${SERVICES[service].name}: ${strongest}${det.rules.length ? `; ${det.rules.length} rule(s) fired` : ""}. Most likely ${label} (${Math.round(top.p * 100)}% confidence).`;

  return {
    fault: top.fault,
    confidence: top.p,
    probs,
    top3: ranked.slice(0, 3),
    evidence,
    summary,
    source: useClf ? models.kind : "placeholder",
  };
}
