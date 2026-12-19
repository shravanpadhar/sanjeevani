import "server-only";
import type { ProviderConfig } from "./providers";

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export type ChatResult =
  | { ok: true; text: string; tokensIn: number; tokensOut: number }
  | { ok: false; kind: "rate_limit" | "server" | "timeout" | "not_found" | "bad_request" | "network"; status?: number; retryAfter?: number; message: string };

export const LLM_TIMEOUT_MS = 12_000;

/** One OpenAI-compatible chat call with timeout and error classification. No retries here. */
export async function chat(
  p: ProviderConfig,
  messages: ChatMessage[],
  opts: { json?: boolean; maxTokens?: number; fetchImpl?: typeof fetch } = {},
): Promise<ChatResult> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), LLM_TIMEOUT_MS);
  const f = opts.fetchImpl ?? fetch;
  try {
    const body: Record<string, unknown> = {
      model: p.model,
      messages,
      temperature: 0.2,
      max_tokens: opts.maxTokens ?? 700,
      ...(p.extra ?? {}),
    };
    if (opts.json && p.jsonMode) body.response_format = { type: "json_object" };
    const res = await f(`${p.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${p.apiKey}` },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (res.status === 429) {
      const ra = Number(res.headers.get("retry-after") ?? "30");
      return { ok: false, kind: "rate_limit", status: 429, retryAfter: Number.isFinite(ra) ? ra : 30, message: "rate limited" };
    }
    if (res.status === 404) return { ok: false, kind: "not_found", status: 404, message: "MODEL_NOT_FOUND" };
    if (res.status >= 500) return { ok: false, kind: "server", status: res.status, message: `HTTP ${res.status}` };
    if (!res.ok) {
      const t = await res.text().catch(() => "");
      const notFound = /model.*(not.*found|does not exist|decommission|deprecat)/i.test(t);
      return { ok: false, kind: notFound ? "not_found" : "bad_request", status: res.status, message: notFound ? "MODEL_NOT_FOUND" : `HTTP ${res.status}` };
    }
    const j = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    return {
      ok: true,
      text: j.choices?.[0]?.message?.content ?? "",
      tokensIn: j.usage?.prompt_tokens ?? 0,
      tokensOut: j.usage?.completion_tokens ?? 0,
    };
  } catch (e) {
    if ((e as Error).name === "AbortError") return { ok: false, kind: "timeout", message: "timeout" };
    return { ok: false, kind: "network", message: (e as Error).message };
  } finally {
    clearTimeout(timer);
  }
}
