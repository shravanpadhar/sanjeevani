import { describe, expect, it } from "vitest";
import { FAULTS, FAULT_IDS, SERVICE_IDS } from "@/sim/catalog";
import { createWorldState, injectFault, step } from "@/sim/simulator";
import { detect } from "@/detect/detector";
import { evaluateRules } from "@/detect/rules";
import { computeFeatures } from "@/ml/features";
import { loadModels, placeholderBundle } from "@/ml/models";
import { observe } from "@/engine/core";

const combos = FAULT_IDS.flatMap((f) => FAULTS[f].services.map((s) => [f, s] as const));
// Gradual faults build up by design; sudden faults must be caught within 4 ticks.
const GRADUAL = new Set(["memory_leak", "data_drift", "stale_features"]);

describe.each([
  ["trained", loadModels()],
  ["placeholder", placeholderBundle()],
] as const)("detector (%s models)", (_name, models) => {
  it.each(combos)("flags %s on %s within 4 ticks (6 if gradual)", (fault, service) => {
    const s = createWorldState(21, { noise: true, warmupTicks: 20 });
    injectFault(s, service, fault);
    let at = -1;
    for (let i = 1; i <= 6 && at < 0; i++) {
      step(s);
      if (detect(observe(s), s.detector, models)[service].signal) at = i;
    }
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThanOrEqual(GRADUAL.has(fault) ? 6 : 4);
  });

  it("allows at most 1 signal in a 500-tick healthy run", () => {
    const s = createWorldState(31, { noise: true, warmupTicks: 20 });
    let n = 0;
    for (let i = 0; i < 500; i++) {
      step(s);
      const d = detect(observe(s), s.detector, models);
      for (const sv of SERVICE_IDS) if (d[sv].signal && d[sv].streak === 2) n++;
    }
    expect(n).toBeLessThanOrEqual(1);
  });
});

describe("rules", () => {
  it("fire on their fault and not on healthy data", () => {
    const s = createWorldState(4, { noise: false, warmupTicks: 20 });
    for (const sv of SERVICE_IDS) expect(evaluateRules(sv, s.history[sv], computeFeatures(sv, s.history[sv]))).toEqual([]);
    injectFault(s, "llm-gateway", "provider_rate_limit");
    for (let i = 0; i < 5; i++) step(s);
    const hits = evaluateRules("llm-gateway", s.history["llm-gateway"], computeFeatures("llm-gateway", s.history["llm-gateway"]));
    expect(hits.map((h) => h.id)).toContain("rate_limited");
  });

  it("a single noise blip does not produce a signal (debounce)", () => {
    const s = createWorldState(4, { noise: false, warmupTicks: 20 });
    const models = loadModels();
    step(s);
    // fake a one-tick latency blip ×5 (rule latency_3x fires once)
    const last = s.history["inference-api"].at(-1)!;
    last.latency_p95_ms = (last.latency_p95_ms ?? 100) * 5;
    const d1 = detect(observe(s), s.detector, models)["inference-api"];
    expect(d1.raw).toBe(true);
    expect(d1.signal).toBe(false);
    step(s);
    expect(detect(observe(s), s.detector, models)["inference-api"].signal).toBe(false);
  });

  it("feature vectors are stable for a fixed seed", () => {
    const a = createWorldState(8);
    const b = createWorldState(8);
    expect(computeFeatures("inference-api", a.history["inference-api"])).toEqual(computeFeatures("inference-api", b.history["inference-api"]));
  });
});
