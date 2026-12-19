import { describe, expect, it } from "vitest";
import { FAULTS, FAULT_IDS, type ServiceId } from "@/sim/catalog";
import { makeRunner } from "../helpers";

const combos = FAULT_IDS.flatMap((f) => FAULTS[f].services.map((s) => [f, s] as const));

describe("every fault is healed end to end (autonomous)", () => {
  it.each(combos)("%s on %s → resolved within 25 ticks, fault gone by 45", async (fault, service) => {
    const r = makeRunner({ seed: 42 });
    r.inject(service as ServiceId, fault);
    let resolvedAt = -1;
    for (let i = 1; i <= 45; i++) {
      await r.tick();
      const inc = r.incidentFor(service as ServiceId);
      if (resolvedAt < 0 && inc?.status === "resolved") resolvedAt = i;
    }
    const inc = r.incidentFor(service as ServiceId);
    const trace = JSON.stringify(inc?.events.map((e) => `${e.tick} ${e.message}`), null, 1);
    expect(inc, "an incident was opened").toBeDefined();
    expect(resolvedAt, trace).toBeGreaterThan(0);
    expect(resolvedAt, trace).toBeLessThanOrEqual(25);
    expect(inc?.status, trace).toBe("resolved");
    expect(r.state.truth.activeFaults.filter((f) => f.serviceId === service), trace).toHaveLength(0);
    // the agent closed it with a real action (not "self-recovered")
    expect(inc?.actions.some((a) => a.status === "succeeded"), trace).toBe(true);
  });
});

describe("modes", () => {
  it("supervised mode waits for approval", async () => {
    const r = makeRunner({ mode: "supervised" });
    r.inject("llm-gateway", "crash");
    await r.tick(6);
    const inc = r.incidentFor("llm-gateway")!;
    expect(inc.status).toBe("awaiting_approval");
    expect(inc.actions.at(-1)?.status).toBe("proposed");
    expect(r.state.truth.activeFaults).toHaveLength(1);
  });

  it("observe mode never acts", async () => {
    const r = makeRunner({ mode: "observe" });
    r.inject("feature-pipeline", "failing_jobs");
    await r.tick(20);
    const inc = r.incidentFor("feature-pipeline")!;
    expect(inc.actions.every((a) => a.status === "proposed")).toBe(true);
    expect(r.state.pendingEffects).toHaveLength(0);
    expect(r.state.truth.activeFaults).toHaveLength(1);
  });
});

describe("guardrails", () => {
  it("a partial fix is followed by the next action", async () => {
    // memory_leak: the runbook prior prefers clear_cache (partial) first
    const r = makeRunner({ seed: 3 });
    r.inject("inference-api", "memory_leak");
    await r.tick(40);
    const inc = r.incidentFor("inference-api")!;
    const actions = inc.actions.filter((a) => a.status !== "proposed");
    expect(actions[0].action).toBe("clear_cache");
    expect(actions[0].status).toBe("failed");
    expect(actions.some((a) => a.action === "restart_service" && a.status === "succeeded")).toBe(true);
    expect(inc.status).toBe("resolved");
  });

  it("a different fault during the watch window opens a new incident instead of a false relapse", async () => {
    const r = makeRunner({ seed: 4 });
    r.inject("feature-pipeline", "stale_features");
    let first = r.incidentFor("feature-pipeline");
    for (let i = 0; i < 30 && !(first?.status === "resolved" && first.watchUntil !== null); i++) {
      await r.tick();
      first = r.incidentFor("feature-pipeline");
    }
    expect(first?.status).toBe("resolved");
    expect(first?.watchUntil).not.toBeNull();

    r.inject("feature-pipeline", "crash");
    await r.tick(25);
    const incs = r.incidents.filter((i) => i.serviceId === "feature-pipeline");
    const trace = JSON.stringify(incs.map((i) => i.events.map((e) => `${e.tick} ${e.message}`)), null, 1);
    expect(incs, trace).toHaveLength(2);
    expect(incs[0].status, trace).toBe("resolved");
    expect(incs[0].diagnosis?.fault, trace).toBe("stale_features");
    expect(incs[0].actions.filter((a) => a.status === "failed"), trace).toHaveLength(0);
    expect(incs[1].diagnosis?.fault, trace).toBe("crash");
    expect(incs[1].status, trace).toBe("resolved");
    const stat = (await r.repo.getActionStats()).find((s) => s.faultType === "stale_features" && s.action === "rerun_job");
    expect(stat?.successes, trace).toBe(1);
    expect(stat?.failures ?? 0, trace).toBe(0);
  });

  it("escalates after max attempts", async () => {
    const r = makeRunner({ seed: 5, settings: { maxAttempts: 1 } });
    r.inject("inference-api", "memory_leak");
    await r.tick(30);
    const inc = r.incidentFor("inference-api")!;
    expect(inc.status).toBe("escalated");
    expect(inc.attempts).toBe(1);
  });

  it("respects cooldowns and the circuit breaker", async () => {
    const r = makeRunner({ seed: 9 });
    r.state.breaker.restart_service = { failures: [], openUntil: 10_000 };
    r.inject("llm-gateway", "crash");
    await r.tick(12);
    const inc = r.incidentFor("llm-gateway")!;
    expect(inc.actions.some((a) => a.action === "restart_service" && a.status !== "proposed")).toBe(false);
  });

  it("learning ranks the correct fix first after experience", async () => {
    const r = makeRunner({ seed: 11 });
    for (let k = 0; k < 2; k++) {
      r.inject("llm-gateway", "provider_rate_limit");
      await r.tick(60);
    }
    r.inject("llm-gateway", "provider_rate_limit");
    await r.tick(8);
    const inc = r.incidentFor("llm-gateway")!;
    const first = inc.actions.find((a) => a.status !== "proposed");
    expect(first?.action).toBe("failover_provider");
  });
});
