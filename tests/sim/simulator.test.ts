import { describe, expect, it } from "vitest";
import { FAULTS, FAULT_IDS, SERVICES, SERVICE_IDS, metricSpec, type ServiceId } from "@/sim/catalog";
import { applyAction, createWorldState, injectFault, step, stepN } from "@/sim/simulator";
import { activeFaultOn } from "@/sim/truth";

const combos = FAULT_IDS.flatMap((f) => FAULTS[f].services.map((s) => [f, s] as const));

function outOfRange(state: ReturnType<typeof createWorldState>, s: ServiceId) {
  const p = state.history[s].at(-1)!;
  return SERVICES[s].metrics.some((m) => {
    const v = p[m];
    if (v === undefined) return false;
    const spec = metricSpec(s, m);
    return v < spec.lo || v > spec.hi;
  });
}

describe("simulator", () => {
  it("is deterministic: same seed → identical 200-tick run", () => {
    const a = createWorldState(123);
    const b = createWorldState(123);
    injectFault(a, "llm-gateway", "cost_spike");
    injectFault(b, "llm-gateway", "cost_spike");
    stepN(a, 200);
    stepN(b, 200);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("rejects invalid service × fault combos and double faults", () => {
    const s = createWorldState(1);
    expect(injectFault(s, "feature-pipeline", "bad_deploy").ok).toBe(false);
    expect(injectFault(s, "inference-api", "crash").ok).toBe(true);
    expect(injectFault(s, "inference-api", "memory_leak").ok).toBe(false);
  });

  it.each(combos)("%s on %s moves symptoms out of range within 6 ticks", (fault, service) => {
    const s = createWorldState(9, { noise: false });
    injectFault(s, service, fault);
    let hit = false;
    for (let i = 0; i < 6 && !hit; i++) {
      step(s);
      hit = outOfRange(s, service);
    }
    expect(hit).toBe(true);
  });

  it.each(combos)("correct action clears %s on %s within 4 ticks", (fault, service) => {
    const s = createWorldState(5, { noise: false });
    injectFault(s, service, fault);
    stepN(s, 4);
    const r = applyAction(s, service, FAULTS[fault].correct);
    expect(r.ok).toBe(true);
    stepN(s, 4 + (FAULTS[fault].correct === "trigger_retrain" ? 8 : 0));
    expect(activeFaultOn(s, service)).toBeUndefined();
  });

  it("a partial fix relapses (latency spike + clear_cache)", () => {
    const s = createWorldState(5, { noise: false });
    injectFault(s, "inference-api", "latency_spike");
    stepN(s, 4);
    applyAction(s, "inference-api", "clear_cache");
    stepN(s, 3);
    expect(outOfRange(s, "inference-api")).toBe(false);
    stepN(s, 8);
    expect(activeFaultOn(s, "inference-api")).toBeDefined();
    expect(outOfRange(s, "inference-api")).toBe(true);
  });

  it("a wrong action only has its cost", () => {
    const s = createWorldState(5, { noise: false });
    injectFault(s, "feature-pipeline", "failing_jobs");
    stepN(s, 3);
    applyAction(s, "feature-pipeline", "scale_out");
    stepN(s, 4);
    expect(activeFaultOn(s, "feature-pipeline")?.fault).toBe("failing_jobs");
  });

  it("healthy runs stay in range for 500 ticks (noise off)", () => {
    const s = createWorldState(77, { noise: false });
    for (let i = 0; i < 500; i++) {
      step(s);
      for (const sv of SERVICE_IDS) expect(outOfRange(s, sv)).toBe(false);
    }
  });

  it("keeps the ring buffer at 120 points", () => {
    const s = createWorldState(3);
    stepN(s, 300);
    for (const sv of SERVICE_IDS) expect(s.history[sv]).toHaveLength(120);
  });
});
