import { z } from "zod";
import { ACTION_IDS, FAULT_IDS } from "@/sim/catalog";

export const RcaSchema = z.object({
  fault: z.enum([...FAULT_IDS, "unknown"]),
  confidence: z.coerce.number().min(0).max(1),
  explanation: z.string().min(1).max(1200),
  evidence_used: z.array(z.string().max(300)).max(12).default([]),
  suggested_action: z.enum(ACTION_IDS),
  caveats: z.string().max(500).optional().nullable(),
});

export type Rca = z.infer<typeof RcaSchema>;

/** Pull the first JSON object out of a reply (models sometimes wrap it in prose or fences). */
export function extractJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try {
    return JSON.parse(t);
  } catch {
    const a = t.indexOf("{");
    const b = t.lastIndexOf("}");
    if (a >= 0 && b > a) {
      try {
        return JSON.parse(t.slice(a, b + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

export function parseRca(text: string): Rca | null {
  const j = extractJson(text);
  if (!j) return null;
  const r = RcaSchema.safeParse(j);
  return r.success ? r.data : null;
}
