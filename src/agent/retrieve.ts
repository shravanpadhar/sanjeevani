import type { ServiceId } from "@/sim/catalog";
import type { SimilarIncident } from "./types";

export interface RetrievalStore {
  findSimilar(worldId: string, serviceId: ServiceId, queryText: string, excludeId: string): Promise<SimilarIncident[]>;
}

/** Build the full-text query for similar incidents. */
export function similarityQuery(serviceId: ServiceId, fault: string, rules: string[]): string {
  return [serviceId, fault, ...rules].join(" ");
}

/** Tokenizer shared by the in-memory store (Postgres uses its own FTS). */
export function tokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .flatMap((t) => [t, ...t.split("_")])
      .filter((t) => t.length > 2),
  );
}
