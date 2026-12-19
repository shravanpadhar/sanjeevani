/**
 * Benchmark: in-process, no DB, no network by default.
 *   npm run eval                       # 300 fault + 30 fault-free scenarios, writes eval/results.json + REPORT.md
 *   npm run eval -- --scenarios 20     # smoke test
 *   npm run eval -- --check            # fail if recovery success drops > 5 points vs committed results.json
 *   npm run eval -- --llm 30           # also score 30 scenarios with the LLM (needs GROQ_API_KEY etc.)
 */
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { FAULTS, FAULT_IDS, SERVICE_IDS, TICK_SECONDS, type FaultId, type ServiceId } from "../src/sim/catalog";
import { createWorldState, injectFault, step } from "../src/sim/simulator";
import { createRng, int, next } from "../src/sim/rng";
import { faultAt, isAnomalousAt } from "../src/sim/truth";
import { MemoryRepo } from "../src/db/memory";
import { stepWorld } from "../src/engine/core";
import { loadModels } from "../src/ml/models";
import { DEFAULT_SETTINGS, type Incident } from "../src/agent/types";
import type { DetectorConfig } from "../src/detect/detector";
import type { EvalConfigResult, EvalResults } from "../src/engine/eval-results";

const argv = process.argv.slice(2);
const num = (name: string, def: number) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? Number(argv[i + 1]) : def;
};
const SEED = num("seed", 7);
const N = num("scenarios", 300);
const FAULT_FREE = Math.max(2, Math.round(N / 10));
const LLM_N = num("llm", 0);
const CHECK = argv.includes("--check");
const HORIZON = 70;

type Scenario = { idx: number; seed: number; service: ServiceId | null; fault: FaultId | null; onset: number };

function scenarios(): Scenario[] {
  const r = createRng(SEED);
  const combos = FAULT_IDS.flatMap((f) => FAULTS[f].services.map((s) => ({ f, s })));
  const out: Scenario[] = [];
  for (let i = 0; i < N; i++) {
    const c = combos[i % combos.length];
    out.push({ idx: i, seed: 10_000 + int(r, 0, 1e6), service: c.s, fault: c.f, onset: int(r, 5, 20) });
  }
  for (let i = 0; i < FAULT_FREE; i++) out.push({ idx: N + i, seed: 20_000 + int(r, 0, 1e6), service: null, fault: null, onset: 0 });
  // deterministic shuffle so learning sees a mixed stream
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next(r) * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

type Config = { name: string; label: string; detector: DetectorConfig; useClassifier: boolean; learning: boolean };

const CONFIGS: Config[] = [
  { name: "A", label: "rules only", detector: { useRules: true, useAnomaly: false, debounce: 2 }, useClassifier: false, learning: true },
  { name: "B", label: "rules + Isolation Forest", detector: { useRules: true, useAnomaly: true, debounce: 2 }, useClassifier: false, learning: true },
  { name: "C", label: "B + classifier diagnosis (learning on)", detector: { useRules: true, useAnomaly: true, debounce: 2 }, useClassifier: true, learning: true },
  { name: "D", label: "C with learning off", detector: { useRules: true, useAnomaly: true, debounce: 2 }, useClassifier: true, learning: false },
];

type ScenarioResult = {
  idx: number;
  fault: FaultId | null;
  service: ServiceId | null;
  tp: number;
  fp: number;
  fn: number;
  ticks: number;
  falseIncidents: number;
  detected: boolean;
  mttd: number | null;
  recovered: boolean;
  mttr: number | null;
  firstActionOk: boolean | null;
  escalated: boolean;
  rcaCorrect: boolean | null;
  incident: Incident | null;
};

async function runScenario(sc: Scenario, cfg: Config, repo: MemoryRepo, observeOnly = false): Promise<ScenarioResult> {
  const models = loadModels();
  const state = createWorldState(sc.seed, { noise: true, warmupTicks: 20 });
  const incidents: Incident[] = [];
  let id = 0;
  const res: ScenarioResult = { idx: sc.idx, fault: sc.fault, service: sc.service, tp: 0, fp: 0, fn: 0, ticks: 0, falseIncidents: 0, detected: false, mttd: null, recovered: false, mttr: null, firstActionOk: null, escalated: false, rcaCorrect: null, incident: null };
  let startTick = -1;
  const total = sc.fault ? sc.onset + HORIZON : HORIZON;
  for (let t = 0; t < total; t++) {
    if (sc.fault && sc.service && t === sc.onset) {
      injectFault(state, sc.service, sc.fault, {});
      startTick = state.tick + 1;
    }
    const out = await stepWorld(state, incidents, {
      worldId: `eval-${cfg.name}-${sc.idx}`,
      mode: observeOnly ? "observe" : "autonomous",
      settings: { ...DEFAULT_SETTINGS, learning: cfg.learning },
      store: repo,
      models,
      newId: () => `inc-${cfg.name}-${sc.idx}-${++id}`,
      detector: cfg.detector,
      useClassifier: cfg.useClassifier,
    });
    void step;
    for (const s of SERVICE_IDS) {
      const truth = isAnomalousAt(state, s, state.tick);
      const pred = out.detections[s].signal;
      if (pred && truth) res.tp++;
      else if (pred && !truth) {
        // signals while an incident is already open on a fixed service are recovery tails, not false alarms
        res.fp++;
      } else if (!pred && truth) res.fn++;
      res.ticks++;
    }
  }
  for (const inc of incidents) {
    const gt = faultAt(state, inc.serviceId, inc.detectedTick);
    if (!gt) res.falseIncidents++;
  }
  if (sc.fault && sc.service) {
    const inc = incidents.find((i) => i.serviceId === sc.service && faultAt(state, i.serviceId, i.detectedTick) === sc.fault) ?? null;
    res.incident = inc;
    if (inc) {
      res.detected = true;
      res.mttd = (inc.detectedTick - startTick + 1) * TICK_SECONDS;
      const cleared = !state.truth.activeFaults.some((f) => f.serviceId === sc.service);
      const log = state.truth.faultLog.find((e) => e.serviceId === sc.service && e.fault === sc.fault);
      const byAgent = !!log?.endedBy && log.endedBy !== "chaos_clear" && log.endedBy !== "human";
      res.recovered = cleared && byAgent && inc.status === "resolved";
      if (res.recovered && inc.resolvedTick !== null) res.mttr = (inc.resolvedTick - inc.detectedTick) * TICK_SECONDS;
      const first = inc.actions.find((a) => a.status === "succeeded" || a.status === "failed");
      res.firstActionOk = first ? first.status === "succeeded" && first.action === inc.actions.find((a) => a.status === "succeeded")?.action && inc.actions.filter((a) => a.status === "failed").length === 0 : null;
      res.escalated = inc.status === "escalated";
      res.rcaCorrect = inc.diagnosis ? inc.diagnosis.fault === sc.fault : false;
    }
  }
  return res;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const r4 = (x: number | null) => (x === null ? null : Math.round(x * 1e4) / 1e4);

async function runConfig(cfg: Config, list: Scenario[]) {
  const repo = new MemoryRepo();
  const results: ScenarioResult[] = [];
  for (const sc of list) {
    // Detection is scored on an observe-only run so it doesn't depend on how fast the agent fixes things.
    const det = await runScenario(sc, cfg, new MemoryRepo(), true);
    const r = await runScenario(sc, cfg, repo);
    results.push({ ...r, tp: det.tp, fp: det.fp, fn: det.fn, ticks: det.ticks, falseIncidents: det.falseIncidents });
  }
  const tp = results.reduce((a, r) => a + r.tp, 0);
  const fp = results.reduce((a, r) => a + r.fp, 0);
  const fn = results.reduce((a, r) => a + r.fn, 0);
  const ticks = results.reduce((a, r) => a + r.ticks, 0);
  const faulty = results.filter((r) => r.fault);
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp + fn ? tp / (tp + fn) : 0;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  const acted = faulty.filter((r) => r.firstActionOk !== null);
  const diagnosed = faulty.filter((r) => r.rcaCorrect !== null);
  const summary: EvalConfigResult = {
    name: cfg.name,
    label: cfg.label,
    detection: { precision: r4(precision)!, recall: r4(recall)!, f1: r4(f1)!, falseAlarmsPer1k: r4((results.reduce((a, r) => a + r.falseIncidents, 0) / ticks) * 1000)! },
    mttdSeconds: r4(mean(faulty.filter((r) => r.mttd !== null).map((r) => r.mttd!))),
    mttrSeconds: r4(mean(faulty.filter((r) => r.mttr !== null).map((r) => r.mttr!))),
    recoverySuccess: r4(faulty.filter((r) => r.recovered).length / faulty.length)!,
    firstActionSuccess: r4(acted.length ? acted.filter((r) => r.firstActionOk).length / acted.length : 0)!,
    escalation: r4(faulty.filter((r) => r.escalated).length / faulty.length)!,
    rcaAccuracy: r4(diagnosed.length ? diagnosed.filter((r) => r.rcaCorrect).length / diagnosed.length : null),
  };
  return { summary, results, repo };
}

function rolling(results: ScenarioResult[], w = 30): number[] {
  const seq = results.filter((r) => r.firstActionOk !== null).map((r) => (r.firstActionOk ? 1 : 0));
  return seq.map((_, i) => {
    const win = seq.slice(Math.max(0, i - w + 1), i + 1);
    return win.reduce((a: number, b: number) => a + b, 0) / win.length;
  });
}

function confusion(results: ScenarioResult[]) {
  const out: EvalResults["confusion"] = {};
  for (const s of SERVICE_IDS) {
    const classes = FAULT_IDS.filter((f) => FAULTS[f].services.includes(s));
    const matrix = classes.map(() => classes.map(() => 0));
    for (const r of results) {
      if (r.service !== s || !r.fault || !r.incident?.diagnosis) continue;
      const i = classes.indexOf(r.fault);
      const j = classes.indexOf(r.incident.diagnosis.fault);
      if (i >= 0 && j >= 0) matrix[i][j]++;
    }
    out[s] = { classes, matrix };
  }
  return out;
}

async function llmScore(results: ScenarioResult[], n: number) {
  if (!n) return null;
  if (!process.env.GROQ_API_KEY && !process.env.GEMINI_API_KEY && !process.env.OPENROUTER_API_KEY) {
    console.log("--llm requested but no LLM key in env: skipping LLM scoring.");
    return null;
  }
  const { explain } = await import("../src/llm/router");
  const repo = new MemoryRepo();
  const picked = results.filter((r) => r.incident?.diagnosis && r.fault).slice(0, n);
  let local = 0, llm = 0, agree = 0, scored = 0;
  for (const r of picked) {
    const inc = r.incident!;
    const out = await explain({ repo }, null, inc, {
      serviceId: inc.serviceId,
      rules: inc.detection.rules,
      anomaly: inc.detection.anomaly,
      threshold: inc.detection.threshold,
      history: [],
      logs: [],
      changes: [],
      top3: inc.diagnosis!.top3,
    });
    if (!out.ok) continue;
    scored++;
    if (inc.diagnosis!.fault === r.fault) local++;
    if (out.diagnosis.fault === r.fault) llm++;
    if (out.diagnosis.agreed) agree++;
  }
  return scored ? { scenarios: scored, localAccuracy: r4(local / scored)!, llmAccuracy: r4(llm / scored)!, agreement: r4(agree / scored)! } : null;
}

function gitSha(): string | null {
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return null;
  }
}

export async function runEval() {
  const list = scenarios();
  const runs = [];
  for (const cfg of CONFIGS) {
    const t0 = Date.now();
    const r = await runConfig(cfg, list);
    console.log(`${cfg.name} ${cfg.label}: F1 ${r.summary.detection.f1} recovery ${r.summary.recoverySuccess} first-action ${r.summary.firstActionSuccess} MTTR ${r.summary.mttrSeconds}s (${Date.now() - t0} ms)`);
    runs.push(r);
  }
  const C = runs[2];
  const D = runs[3];
  const on = rolling(C.results);
  const off = rolling(D.results);
  const curve = on.map((v, i) => ({ index: i + 1, on: r4(v)!, off: r4(off[i] ?? off.at(-1) ?? 0)! })).filter((_, i) => i % 5 === 0 || i === on.length - 1);
  const models = loadModels();
  const results: EvalResults = {
    generatedAt: new Date().toISOString(),
    gitSha: gitSha(),
    seed: SEED,
    scenarios: N,
    faultFree: FAULT_FREE,
    model: { kind: models.kind, created: models.card?.created ?? null, trainedOn: models.card?.trained_on ?? (models.kind === "trained" ? "kaggle" : null) },
    configs: runs.map((r) => r.summary),
    headline: {
      recoverySuccess: C.summary.recoverySuccess,
      mttrSeconds: C.summary.mttrSeconds,
      detectionF1: C.summary.detection.f1,
      rcaAccuracy: C.summary.rcaAccuracy,
    },
    learningCurve: curve,
    llm: await llmScore(C.results, LLM_N),
    confusion: confusion(C.results),
  };
  return results;
}

function report(r: EvalResults): string {
  const pct = (x: number | null) => (x === null ? "–" : `${(x * 100).toFixed(1)}%`);
  const sec = (x: number | null) => (x === null ? "–" : `${x.toFixed(1)} s`);
  const lines = [
    "# Sanjeevani benchmark report",
    "",
    `Generated ${r.generatedAt} · git ${r.gitSha ?? "n/a"} · seed ${r.seed} · ${r.scenarios} fault scenarios + ${r.faultFree} fault-free · model: ${r.model.kind}${r.model.created ? ` (${r.model.created}, ${r.model.trainedOn})` : ""}`,
    "",
    "All numbers come from `npm run eval` (in-process simulation, autonomous mode, default guardrails). Nothing here is hand-edited.",
    "",
    "## Headline (config C)",
    "",
    `| Recovery success | MTTR | Detection F1 | RCA top-1 accuracy |`,
    `|---|---|---|---|`,
    `| ${pct(r.headline.recoverySuccess)} | ${sec(r.headline.mttrSeconds)} | ${r.headline.detectionF1.toFixed(3)} | ${pct(r.headline.rcaAccuracy)} |`,
    "",
    "## Ablations",
    "",
    "| Config | Precision | Recall | F1 | False incidents /1k service-ticks | MTTD | MTTR | Recovery | First-action success | Escalated | RCA acc. |",
    "|---|---|---|---|---|---|---|---|---|---|---|",
    ...r.configs.map(
      (c) =>
        `| ${c.name}: ${c.label} | ${c.detection.precision.toFixed(3)} | ${c.detection.recall.toFixed(3)} | ${c.detection.f1.toFixed(3)} | ${c.detection.falseAlarmsPer1k.toFixed(2)} | ${sec(c.mttdSeconds)} | ${sec(c.mttrSeconds)} | ${pct(c.recoverySuccess)} | ${pct(c.firstActionSuccess)} | ${pct(c.escalation)} | ${pct(c.rcaAccuracy)} |`,
    ),
    "",
    "Detection precision/recall are per service-tick against ground truth (anomalous once a fault reaches half strength). MTTD is from fault onset to incident; MTTR from incident to verified recovery.",
    "",
    "## Learning",
    "",
    `First-action success with learning on (C): ${pct(r.configs[2].firstActionSuccess)}; off (D): ${pct(r.configs[3].firstActionSuccess)}. Rolling window of 30 scenarios: start ${pct(r.learningCurve[0]?.on ?? null)} → end ${pct(r.learningCurve.at(-1)?.on ?? null)} (on) vs ${pct(r.learningCurve.at(-1)?.off ?? null)} (off).`,
    "",
  ];
  if (r.llm) lines.push("## LLM vs local", "", `${r.llm.scenarios} scenarios: local ${pct(r.llm.localAccuracy)}, LLM ${pct(r.llm.llmAccuracy)}, agreement ${pct(r.llm.agreement)}.`, "");
  return lines.join("\n");
}

async function main() {
  const t0 = Date.now();
  const out = path.join(process.cwd(), "eval", "results.json");
  const prev = fs.existsSync(out) ? (JSON.parse(fs.readFileSync(out, "utf8")) as EvalResults) : null;
  const r = await runEval();
  if (CHECK) {
    if (prev && r.headline.recoverySuccess < prev.headline.recoverySuccess - 0.05 && N === prev.scenarios) {
      console.error(`Regression: recovery success ${r.headline.recoverySuccess} vs committed ${prev.headline.recoverySuccess}`);
      process.exit(1);
    }
    console.log("Regression check passed.");
    if (N !== 300) return; // smoke runs don't overwrite the committed results
  }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(r, null, 2) + "\n");
  fs.writeFileSync(path.join(process.cwd(), "eval", "REPORT.md"), report(r));
  console.log(`Wrote eval/results.json and eval/REPORT.md in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

if (process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("scripts/run-eval.ts")) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
