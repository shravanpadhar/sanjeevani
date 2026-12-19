import "server-only";
import { env } from "@/lib/env";

export type ProviderId = "groq" | "gemini" | "openrouter";

export type ProviderConfig = {
  id: ProviderId;
  label: string;
  baseUrl: string;
  apiKey?: string;
  model?: string;
  jsonMode: boolean;
  extra?: Record<string, unknown>;
};

export function providerConfigs(opts: { postmortem?: boolean } = {}): ProviderConfig[] {
  const e = env();
  return [
    {
      id: "groq",
      label: "Groq",
      baseUrl: "https://api.groq.com/openai/v1",
      apiKey: e.GROQ_API_KEY,
      model: opts.postmortem ? e.LLM_POSTMORTEM_MODEL : e.LLM_PRIMARY_MODEL,
      jsonMode: true,
      extra: { reasoning_effort: "low" },
    },
    {
      id: "gemini",
      label: "Gemini",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      apiKey: e.GEMINI_API_KEY,
      model: e.GEMINI_MODEL,
      jsonMode: true,
    },
    {
      id: "openrouter",
      label: "OpenRouter",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: e.OPENROUTER_API_KEY,
      model: e.OPENROUTER_MODEL,
      jsonMode: false,
      // Free reasoning models otherwise spend the token budget thinking and return no JSON.
      extra: { reasoning: { effort: "low", exclude: true } },
    },
  ];
}

export const isConfigured = (p: ProviderConfig) => !!p.apiKey && !!p.model;
