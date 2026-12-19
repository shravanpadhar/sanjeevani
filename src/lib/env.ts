import "server-only";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().url().optional().or(z.literal("")),
  GROQ_API_KEY: z.string().optional(),
  LLM_PRIMARY_MODEL: z.string().default("openai/gpt-oss-20b"),
  LLM_POSTMORTEM_MODEL: z.string().default("openai/gpt-oss-120b"),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().optional(),
  OPENROUTER_API_KEY: z.string().optional(),
  OPENROUTER_MODEL: z.string().optional(),
  LLM_DAILY_BUDGET: z.coerce.number().int().min(0).max(1000).default(80),
  SESSION_SECRET: z.string().optional(),
  ADMIN_EMAIL: z.string().optional(),
  ADMIN_PASSWORD_HASH_B64: z.string().optional(),
  CRON_SECRET: z.string().optional(),
  NEXT_PUBLIC_APP_URL: z.string().optional(),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

/** Validated server env. In production DATABASE_URL, SESSION_SECRET and CRON_SECRET are required. */
export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new Error(`Invalid env: ${first.path.join(".")} (${first.message})`);
  }
  const e = parsed.data;
  if (e.NODE_ENV === "production" && process.env.SANJEEVANI_ALLOW_MEMORY !== "1") {
    for (const k of ["DATABASE_URL", "SESSION_SECRET", "CRON_SECRET"] as const) {
      if (!e[k]) throw new Error(`Missing env: ${k}`);
    }
  }
  cached = e;
  return e;
}

/** Session secret; a fixed dev-only fallback keeps local runs working without .env.local. */
export function sessionSecret(): Uint8Array {
  const s = env().SESSION_SECRET || (env().NODE_ENV === "production" ? "" : "dev-only-insecure-secret-change-me-0123456789");
  if (!s) throw new Error("Missing env: SESSION_SECRET");
  return new TextEncoder().encode(s);
}

export function resetEnvCache() {
  cached = null;
}
