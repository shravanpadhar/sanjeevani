import { handle, ok } from "@/lib/http";
import { loadEvalResults } from "@/engine/eval-results";

export const runtime = "nodejs";

export const GET = handle(async () => ok(loadEvalResults()));
