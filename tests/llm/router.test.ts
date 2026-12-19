import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRepo } from "@/db/memory";
import { explain, resetRouterState, cacheKey, today } from "@/llm/router";
import { parseRca } from "@/llm/schemas";
import type { ProviderConfig } from "@/llm/providers";
import type { Incident } from "@/agent/types";
import type { RcaInput } from "@/llm/prompts";
import { resetEnvCache } from "@/lib/env";

const P = (id: ProviderConfig["id"]): ProviderConfig => ({ id, label: id, baseUrl: `https://${id}.test`, apiKey: "k", model: "m", jsonMode: true });
const providers = [P("groq"), P("gemini"), P("openrouter")];

const good = JSON.stringify({ fault: "crash", confidence: 0.9, explanation: "up=0 and errors 100%.", evidence_used: ["up=0"], suggested_action: "restart_service" });
const reply = (text: string, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ choices: [{ message: { content: text } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), { status, headers });

const inc = { id: "i1", diagnosis: { fault: "crash", top3: [{ fault: "crash", p: 0.9 }] } } as unknown as Incident;
const input: RcaInput = { serviceId: "llm-gateway", rules: [], anomaly: 0.6, threshold: 0.5, history: [], logs: [], changes: [], top3: [{ fault: "crash", p: 0.9 }] };

beforeEach(() => {
  resetRouterState();
  resetEnvCache();
  process.env.LLM_DAILY_BUDGET = "80";
});

describe("LLM router", () => {
  it("falls back to Gemini on a Groq 429", async () => {
    const repo = new MemoryRepo();
    const fetchImpl = vi.fn(async (url: string | URL | Request) =>
      String(url).includes("groq") ? new Response("", { status: 429, headers: { "retry-after": "20" } }) : reply(good),
    ) as unknown as typeof fetch;
    const r = await explain({ repo, fetchImpl, providers }, null, inc, input);
    expect(r.ok && r.diagnosis.provider).toBe("gemini");
    expect(r.ok && r.diagnosis.agreed).toBe(true);
    const usage = await repo.getLlmUsage(today());
    expect(usage.find((u) => u.provider === "groq")?.errors).toBe(1);
  });

  it("repairs invalid JSON once, then falls back", async () => {
    const repo = new MemoryRepo();
    const calls: string[] = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      calls.push(String(url));
      return String(url).includes("groq") ? reply("not json at all") : reply(good);
    }) as unknown as typeof fetch;
    const r = await explain({ repo, fetchImpl, providers }, null, inc, { ...input, anomaly: 0.9 });
    expect(calls.filter((c) => c.includes("groq"))).toHaveLength(2);
    expect(r.ok && r.diagnosis.provider).toBe("gemini");
  });

  it("rejects unknown enum values", () => {
    expect(parseRca(JSON.stringify({ fault: "aliens", confidence: 0.5, explanation: "x", suggested_action: "restart_service" }))).toBeNull();
    expect(parseRca(JSON.stringify({ fault: "crash", confidence: 0.5, explanation: "x", suggested_action: "delete_prod" }))).toBeNull();
    expect(parseRca("```json\n" + good + "\n```")?.fault).toBe("crash");
  });

  it("makes no call when the budget is used up", async () => {
    const repo = new MemoryRepo();
    process.env.LLM_DAILY_BUDGET = "1";
    resetEnvCache();
    await repo.bumpLlmUsage(today(), "groq", { calls: 1 });
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const r = await explain({ repo, fetchImpl, providers }, null, inc, { ...input, anomaly: 0.7 });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(!r.ok && r.note.status).toBe("budget");
  });

  it("serves a cache hit without calling", async () => {
    const repo = new MemoryRepo();
    await repo.putLlmCache(cacheKey(input), { rca: JSON.parse(good), provider: "Groq", model: "m" });
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const r = await explain({ repo, fetchImpl, providers }, null, inc, input);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(r.ok && r.diagnosis.cached).toBe(true);
  });

  it("works offline with no keys at all", async () => {
    const repo = new MemoryRepo();
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const r = await explain({ repo, fetchImpl, providers: [] }, null, inc, { ...input, anomaly: 0.55 });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(!r.ok && r.note.status).toBe("offline");
  });
});
