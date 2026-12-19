import "server-only";
import crypto from "node:crypto";
import { ACTIONS, FAULTS, type FaultId } from "@/sim/catalog";
import type { Repo } from "@/db/repo";
import type { Incident, LlmDiagnosis, LlmNote } from "@/agent/types";
import { templatePostmortem } from "@/agent/postmortem";
import { env } from "@/lib/env";
import { chat, type ChatMessage, type ChatResult } from "./client";
import { isConfigured, providerConfigs, type ProviderConfig, type ProviderId } from "./providers";
import { parseRca, type Rca } from "./schemas";
import { PROMPT_VERSION, postmortemMessages, rcaMessages, type RcaInput } from "./prompts";

export const PER_WORLD_DAILY = 8;
export const PER_MINUTE = 4;

/** Providers cooling down after a 429 (in memory, per instance). */
const cooling = new Map<ProviderId, number>();
/** Last error per provider, for /admin. */
export const providerHealth = new Map<ProviderId, { at: number; error: string }>();

export const today = () => new Date().toISOString().slice(0, 10);

export type RouterDeps = { repo: Repo; fetchImpl?: typeof fetch; now?: () => number; providers?: ProviderConfig[] };

export type RcaOutcome =
  | { ok: true; diagnosis: LlmDiagnosis }
  | { ok: false; note: LlmNote };

export function cacheKey(input: RcaInput): string {
  const evidence = {
    v: PROMPT_VERSION,
    s: input.serviceId,
    top: input.top3.slice(0, 2).map((t) => t.fault),
    rules: input.rules.map((r) => r.id).sort(),
    a: Math.round(input.anomaly * 20) / 20,
  };
  return crypto.createHash("sha256").update(JSON.stringify(evidence)).digest("hex");
}

/** Budget checks: global daily, per-world daily, global per-minute. */
export async function checkBudget(repo: Repo, worldId: string | null): Promise<{ ok: true } | { ok: false; why: string }> {
  const usage = await repo.getLlmUsage(today());
  const used = usage.reduce((a, u) => a + u.calls, 0);
  if (used >= env().LLM_DAILY_BUDGET) return { ok: false, why: "daily free quota used" };
  if (worldId) {
    const w = await repo.getWorld(worldId);
    if (w && w.llmDay === today() && w.llmCallsToday >= PER_WORLD_DAILY) return { ok: false, why: "this sandbox's daily AI quota is used" };
  }
  const m = await repo.hitRateLimit("llm:minute", PER_MINUTE, 60_000);
  if (!m.ok) return { ok: false, why: "too many AI calls this minute" };
  return { ok: true };
}

type RouteResult = { ok: true; text: string; provider: ProviderConfig } | { ok: false; reason: string };

/**
 * Fallback chain Groq → Gemini → OpenRouter. Moves on after 429 (and cools the
 * provider for retry-after), 5xx, timeout, model-not-found, or invalid output
 * after one repair retry.
 */
async function route(
  deps: RouterDeps,
  messages: ChatMessage[],
  opts: { json: boolean; validate?: (text: string) => boolean; postmortem?: boolean },
): Promise<RouteResult> {
  const now = deps.now ?? Date.now;
  const providers = (deps.providers ?? providerConfigs({ postmortem: opts.postmortem })).filter(isConfigured);
  if (!providers.length) return { ok: false, reason: "no provider configured" };
  const day = today();
  for (const p of providers) {
    if ((cooling.get(p.id) ?? 0) > now()) continue;
    let msgs = messages;
    for (let attempt = 0; attempt < 2; attempt++) {
      const r: ChatResult = await chat(p, msgs, { json: opts.json, fetchImpl: deps.fetchImpl });
      if (!r.ok) {
        await deps.repo.bumpLlmUsage(day, p.id, { errors: 1 });
        providerHealth.set(p.id, { at: now(), error: r.message });
        if (r.kind === "rate_limit") cooling.set(p.id, now() + (r.retryAfter ?? 30) * 1000);
        break; // next provider
      }
      await deps.repo.bumpLlmUsage(day, p.id, { calls: 1, tokensIn: r.tokensIn, tokensOut: r.tokensOut });
      if (!opts.validate || opts.validate(r.text)) {
        providerHealth.delete(p.id);
        return { ok: true, text: r.text, provider: p };
      }
      // one repair retry
      msgs = [...messages, { role: "assistant", content: r.text.slice(0, 2000) }, { role: "user", content: "Return valid JSON only, matching the required shape and allowed values exactly." }];
      if (attempt === 1) {
        await deps.repo.bumpLlmUsage(day, p.id, { errors: 1 });
        providerHealth.set(p.id, { at: now(), error: "INVALID_JSON" });
      }
    }
  }
  return { ok: false, reason: "all providers failed" };
}

export function toLlmDiagnosis(rca: Rca, localFault: string | null, provider: ProviderConfig, cached = false): LlmDiagnosis {
  return {
    fault: rca.fault as FaultId | "unknown",
    confidence: rca.confidence,
    explanation: rca.explanation,
    evidence_used: rca.evidence_used,
    suggested_action: rca.suggested_action,
    caveats: rca.caveats ?? undefined,
    provider: provider.label,
    model: provider.model ?? "",
    agreed: rca.fault === localFault,
    cached,
  };
}

/** Root-cause second opinion for one incident. Never throws. */
export async function explain(deps: RouterDeps, worldId: string | null, inc: Incident, input: RcaInput): Promise<RcaOutcome> {
  try {
    const key = cacheKey(input);
    const hit = (await deps.repo.getLlmCache(key)) as { rca: Rca; provider: string; model: string } | null;
    if (hit) {
      const d = toLlmDiagnosis(hit.rca, inc.diagnosis?.fault ?? null, { id: "groq", label: hit.provider, baseUrl: "", model: hit.model, jsonMode: true }, true);
      return { ok: true, diagnosis: d };
    }
    const providers = (deps.providers ?? providerConfigs()).filter(isConfigured);
    if (!providers.length) return { ok: false, note: { status: "offline", message: "No LLM key configured; local analysis shown." } };
    const budget = await checkBudget(deps.repo, worldId);
    if (!budget.ok) return { ok: false, note: { status: "budget", message: `AI explanation paused (${budget.why}). Local analysis shown.` } };
    if (worldId) await deps.repo.bumpWorldLlm(worldId, today());
    const r = await route(deps, rcaMessages(input), { json: true, validate: (t) => parseRca(t) !== null });
    if (!r.ok) return { ok: false, note: { status: "offline", message: "AI providers unavailable; local analysis shown." } };
    const rca = parseRca(r.text)!;
    await deps.repo.putLlmCache(key, { rca, provider: r.provider.label, model: r.provider.model });
    return { ok: true, diagnosis: toLlmDiagnosis(rca, inc.diagnosis?.fault ?? null, r.provider) };
  } catch (e) {
    console.error("llm explain failed", e instanceof Error ? e.message : e);
    return { ok: false, note: { status: "error", message: "AI explanation failed; local analysis shown." } };
  }
}

/** Postmortem: LLM if at least a quarter of the daily budget is left, else the template. */
export async function postmortem(deps: RouterDeps, inc: Incident): Promise<string> {
  const fallback = templatePostmortem(inc);
  try {
    const providers = (deps.providers ?? providerConfigs({ postmortem: true })).filter(isConfigured);
    if (!providers.length) return fallback;
    const usage = await deps.repo.getLlmUsage(today());
    const used = usage.reduce((a, u) => a + u.calls, 0);
    if (used > env().LLM_DAILY_BUDGET * 0.75) return fallback;
    const facts = {
      service: inc.serviceId,
      fault: inc.finalFault ? FAULTS[inc.finalFault as FaultId]?.label ?? inc.finalFault : "unknown",
      status: inc.status,
      detected_at_s: inc.detectedTick * 5,
      resolved_at_s: inc.resolvedTick !== null ? inc.resolvedTick * 5 : null,
      signals: inc.detection.rules.map((r) => r.label),
      actions: inc.actions
        .filter((a) => a.status === "succeeded" || a.status === "failed")
        .map((a) => ({ attempt: a.attempt, action: ACTIONS[a.action].label, result: a.status })),
      local_confidence: inc.confidence,
      llm_agreed: inc.llmDiagnosis?.agreed ?? null,
    };
    const r = await route(deps, postmortemMessages(facts), { json: false, postmortem: true, validate: (t) => t.length > 40 });
    return r.ok ? r.text.slice(0, 2500) : fallback;
  } catch {
    return fallback;
  }
}

export function llmStatus() {
  return providerConfigs().map((p) => ({
    id: p.id,
    label: p.label,
    configured: isConfigured(p),
    model: p.model ?? null,
    cooling: (cooling.get(p.id) ?? 0) > Date.now(),
    lastError: providerHealth.get(p.id)?.error ?? null,
  }));
}

/** Tests only. */
export function resetRouterState() {
  cooling.clear();
  providerHealth.clear();
}
