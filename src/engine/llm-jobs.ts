import "server-only";
import type { Repo } from "@/db/repo";
import { LLM_MARK } from "@/db/repo";
import { explain, postmortem } from "@/llm/router";
import type { LlmJob } from "./tick";

/** Runs after the response (next/server `after()`), so recovery never waits on the network. */
export async function runLlmJobs(repo: Repo, worldId: string | null, jobs: LlmJob[]) {
  for (const job of jobs.slice(0, 4)) {
    try {
      if (job.kind === "explain") {
        await repo.updateIncidentLlm(job.incident.id, { llmNote: { status: "pending" } });
        const r = await explain({ repo }, worldId, job.incident, job.input);
        if (r.ok) await repo.updateIncidentLlm(job.incident.id, { llmDiagnosis: r.diagnosis, llmNote: { status: "done" } });
        else await repo.updateIncidentLlm(job.incident.id, { llmNote: r.note });
      } else {
        const fresh = (await repo.getIncidentsByIds([job.incident.id]))[0] ?? job.incident;
        const text = await postmortem({ repo }, fresh);
        if (text !== fresh.postmortem) await repo.updateIncidentLlm(job.incident.id, { postmortem: `${LLM_MARK}\n${text}` });
      }
    } catch (e) {
      console.error("llm job failed", e instanceof Error ? e.message : e);
    }
  }
}
