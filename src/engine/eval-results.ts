import fs from "node:fs";
import path from "node:path";
import { loadModels } from "@/ml/models";

export type EvalConfigResult = {
  name: string;
  label: string;
  detection: { precision: number; recall: number; f1: number; falseAlarmsPer1k: number };
  mttdSeconds: number | null;
  mttrSeconds: number | null;
  recoverySuccess: number;
  firstActionSuccess: number;
  escalation: number;
  rcaAccuracy: number | null;
};

export type EvalResults = {
  generatedAt: string;
  gitSha: string | null;
  seed: number;
  scenarios: number;
  faultFree: number;
  model: { kind: string; created: string | null; trainedOn: string | null };
  configs: EvalConfigResult[];
  headline: { recoverySuccess: number; mttrSeconds: number | null; detectionF1: number; rcaAccuracy: number | null };
  learningCurve: { index: number; on: number; off: number }[];
  llm: { scenarios: number; localAccuracy: number; llmAccuracy: number; agreement: number } | null;
  confusion: Record<string, { classes: string[]; matrix: number[][] }>;
};

export function loadEvalResults(): { results: EvalResults | null; model: ReturnType<typeof modelInfo> } {
  let results: EvalResults | null = null;
  try {
    const p = path.join(process.cwd(), "eval", "results.json");
    if (fs.existsSync(p)) results = JSON.parse(fs.readFileSync(p, "utf8")) as EvalResults;
  } catch {
    results = null;
  }
  return { results, model: modelInfo() };
}

export function modelInfo() {
  const m = loadModels();
  return { kind: m.kind, card: m.card };
}
