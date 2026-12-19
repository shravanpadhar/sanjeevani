import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { scoreSamples, type IForestModel } from "@/ml/iforest";
import { predictProba, type LogRegModel } from "@/ml/logreg";

const dir = path.join(process.cwd(), "ml", "exports");
const has = fs.existsSync(path.join(dir, "parity_vectors.json"));
const read = <T>(f: string): T => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));

describe.skipIf(!has)("scikit-learn parity (ml/exports)", () => {
  const parity = has ? read<Record<string, { X: number[][]; score_samples: number[]; proba: number[][] }>>("parity_vectors.json") : {};
  const iso = has ? read<Record<string, IForestModel>>("anomaly_model.json") : {};
  const clf = has ? read<Record<string, LogRegModel>>("fault_classifier.json") : {};

  for (const svc of Object.keys(parity)) {
    it(`${svc}: Isolation Forest score_samples within 1e-6`, () => {
      const p = parity[svc];
      let max = 0;
      p.X.forEach((x, i) => (max = Math.max(max, Math.abs(scoreSamples(iso[svc], x) - p.score_samples[i]))));
      expect(max).toBeLessThan(1e-6);
    });
    it(`${svc}: logistic regression probabilities within 1e-6`, () => {
      const p = parity[svc];
      let max = 0;
      p.X.forEach((x, i) => {
        const pr = predictProba(clf[svc], x);
        pr.forEach((v, k) => (max = Math.max(max, Math.abs(v - p.proba[i][k]))));
      });
      expect(max).toBeLessThan(1e-6);
    });
  }
});
