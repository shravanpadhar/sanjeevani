import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRepo } from "@/db/memory";
import { setRepo } from "@/db";
import { resetEnvCache } from "@/lib/env";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { name: k, value: jar.get(k)! } : undefined),
    set: (k: string, v: string) => void jar.set(k, v),
    delete: (k: string) => void jar.delete(k),
  }),
}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => void fn() }));

const req = (url: string, init?: RequestInit) => new Request(`http://localhost${url}`, init);
const json = async (r: Response) => ({ status: r.status, body: await r.json() });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

let repo: MemoryRepo;
beforeEach(() => {
  jar.clear();
  repo = new MemoryRepo();
  setRepo(repo);
  process.env.CRON_SECRET = "s3cret-cron";
  process.env.SESSION_SECRET = "x".repeat(64);
  resetEnvCache();
});

describe("API routes", () => {
  it("creates a world and sets the sid cookie", async () => {
    const { POST } = await import("@/app/api/world/route");
    const r = await json(await POST(req("/api/world", { method: "POST" })));
    expect(r.status).toBe(200);
    expect(r.body.data.created).toBe(true);
    expect(jar.get("sid")).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("validates chaos input with zod (400)", async () => {
    const { POST: world } = await import("@/app/api/world/route");
    await world(req("/api/world", { method: "POST" }));
    const { POST } = await import("@/app/api/chaos/route");
    const r = await json(await POST(req("/api/chaos", { method: "POST", body: JSON.stringify({ serviceId: "nope", fault: "crash" }) })));
    expect(r.status).toBe(400);
    expect(r.body.ok).toBe(false);
  });

  it("rate-limits chaos with 429 and retry-after", async () => {
    const { POST: world } = await import("@/app/api/world/route");
    await world(req("/api/world", { method: "POST" }));
    const { POST, DELETE } = await import("@/app/api/chaos/route");
    let last: Response | null = null;
    for (let i = 0; i < 11; i++) {
      last = await POST(req("/api/chaos", { method: "POST", body: JSON.stringify({ serviceId: "llm-gateway", fault: "crash" }) }));
      await DELETE();
    }
    expect(last!.status).toBe(429);
    expect(Number(last!.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("two concurrent ticks: only one steps", async () => {
    const { POST: world } = await import("@/app/api/world/route");
    await world(req("/api/world", { method: "POST" }));
    const w = repo.worlds.get(jar.get("sid")!)!;
    w.lastTickAt = new Date(Date.now() - 6000);
    const { POST } = await import("@/app/api/tick/route");
    const [a, b] = await Promise.all([json(await POST()), json(await POST())]);
    expect([a.body.data.stepped, b.body.data.stepped].sort()).toEqual([0, 1]);
  });

  it("caps catch-up at 12 steps", async () => {
    const { POST: world } = await import("@/app/api/world/route");
    await world(req("/api/world", { method: "POST" }));
    const w = repo.worlds.get(jar.get("sid")!)!;
    w.lastTickAt = new Date(Date.now() - 3600_000);
    const { POST } = await import("@/app/api/tick/route");
    expect((await json(await POST())).body.data.stepped).toBe(12);
  });

  it("carries leftover time to the next tick (9 s elapsed → 1 step, 4 s kept)", async () => {
    const { POST: world } = await import("@/app/api/world/route");
    await world(req("/api/world", { method: "POST" }));
    const w = repo.worlds.get(jar.get("sid")!)!;
    const t0 = Date.now() - 9000;
    w.lastTickAt = new Date(t0);
    const { POST } = await import("@/app/api/tick/route");
    expect((await json(await POST())).body.data.stepped).toBe(1);
    expect(repo.worlds.get(w.id)!.lastTickAt.getTime()).toBe(t0 + 5000);
  });

  it("a visitor can't touch another world's incident (404)", async () => {
    const { POST: world } = await import("@/app/api/world/route");
    await world(req("/api/world", { method: "POST" }));
    await repo.saveIncidents([
      { id: "11111111-1111-4111-8111-111111111111", worldId: "someone-else", serviceId: "llm-gateway", status: "awaiting_approval", detectedTick: 1, resolvedTick: null, detection: { rules: [], anomaly: 0, threshold: 0, firstRawTick: 1 }, diagnosis: null, llmDiagnosis: null, llmNote: null, finalFault: null, confidence: null, similarIds: [], similar: [], postmortem: null, groundTruth: null, attempts: 0, watchUntil: null, verifyStart: null, healthyStreak: 0, actions: [], events: [], isNew: true },
    ]);
    const { POST } = await import("@/app/api/incidents/[id]/approve/route");
    const r = await POST(req("/x", { method: "POST" }), ctx("11111111-1111-4111-8111-111111111111"));
    expect(r.status).toBe(404);
  });

  it("cron routes reject a missing or invalid secret (401)", async () => {
    const { POST } = await import("@/app/api/cron/showcase/route");
    expect((await POST(req("/api/cron/showcase", { method: "POST" }))).status).toBe(401);
    expect((await POST(req("/api/cron/showcase", { method: "POST", headers: { authorization: "Bearer wrong" } }))).status).toBe(401);
    const ok = await POST(req("/api/cron/showcase", { method: "POST", headers: { authorization: "Bearer s3cret-cron" } }));
    expect(ok.status).toBe(200);
  });

  it("admin routes reject visitors (403)", async () => {
    const { GET } = await import("@/app/api/admin/overview/route");
    expect((await GET()).status).toBe(403);
    const { POST } = await import("@/app/api/admin/reset-learning/route");
    expect((await POST()).status).toBe(403);
  });

  it("login fails with a generic message and is rate limited", async () => {
    const { POST } = await import("@/app/api/auth/login/route");
    const body = JSON.stringify({ email: "a@b.co", password: "nope" });
    const first = await json(await POST(req("/api/auth/login", { method: "POST", body })));
    expect(first.status).toBe(401);
    expect(first.body.error.message).toBe("Invalid email or password");
    let last: Response | null = null;
    for (let i = 0; i < 5; i++) last = await POST(req("/api/auth/login", { method: "POST", body }));
    expect(last!.status).toBe(429);
  });
});
