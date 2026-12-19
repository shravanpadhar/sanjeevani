# Architecture

```mermaid
flowchart LR
  UI[Browser UI<br/>polls POST /api/tick every 5 s] --> API[API routes<br/>zod · rate limit · auth]
  GH[GitHub Actions<br/>every 30 min] --> CRON[/api/cron/showcase/]
  API --> TICK[Tick engine<br/>lock · catch-up ≤ 12 · persist]
  CRON --> TICK
  TICK --> SIM[Simulator<br/>3 services · 11 faults]
  TICK --> DET[Detector<br/>11 rules + Isolation Forest]
  DET --> AG[Agent<br/>diagnose · decide · recover · verify · learn]
  AG --> SIM
  TICK --> DB[(Neon Postgres<br/>or MemoryRepo locally)]
  TICK -. after() .-> LLM[LLM router<br/>budget · cache · Groq → Gemini → OpenRouter → offline]
  LLM --> DB
```

## One tick
```mermaid
sequenceDiagram
  participant B as Browser
  participant T as /api/tick
  participant R as Repo
  participant E as Engine
  B->>T: POST (sid cookie)
  T->>R: lock world (4 s lease)
  T->>E: run up to 12 missed steps
  E->>E: step sim → observe → detect → agent.advance
  T->>R: save state + incidents, release lock
  T-->>B: snapshot
  T--)T: after(): LLM jobs for new incidents
```

## Key rules
- The agent and detector see an `Observation` (metrics, logs, deploys, action results), never ground truth. `src/sim/truth.ts` is the only reader of `state.truth`, and ESLint blocks importing it from `src/agent/**` and `src/detect/**`.
- State is a JSON blob per world (ring buffer of 120 points per service). The engine is pure: the same seed and inputs give the same run.
- Two tabs ticking the same world: the lock lets one step; the other reads.
- The LLM runs after the response (`after()`), once per incident, and only writes its explanation and postmortem. It can't trigger actions.

## Folders
| Path | What |
|---|---|
| `src/sim` | seeded simulator, catalog, ground truth |
| `src/ml` | features, Isolation Forest and logistic regression scorers, model loading |
| `src/detect` | rules and debounced detector |
| `src/agent` | diagnosis, playbook, learning, guardrails, decision, verification, orchestrator, postmortems |
| `src/engine` | tick loop, snapshots, reports, showcase, eval results |
| `src/db` | Repo interface, Postgres (Drizzle) and in-memory implementations |
| `src/llm` | providers, client, router, prompts, schemas |
| `src/lib` | env, http envelopes, auth, rate limits, audit |
| `src/app` | pages and API routes |
| `scripts` | dataset export, benchmark, password hash |
| `ml` | Kaggle training script, local runner, exported models |
