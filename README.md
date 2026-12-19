# Sanjeevani

**A self-healing AI agent for production ML systems.** It watches a model API, an LLM gateway and a feature pipeline, finds what broke, applies a safe fix, proves the fix worked, and learns from every incident.

Live demo: _add your Vercel URL here_ · Training notebook: _add your Kaggle URL here_

<!-- Add a 60–90 s GIF of the guided demo here: docs/demo.gif -->

## What it does in 30 seconds
- **Break it:** inject one of 11 realistic faults (bad model deploy, data drift, LLM 429 storm, memory leak, stale features…) into a seeded simulation of an ML platform.
- **Watch it heal:** rules + an Isolation Forest detect the problem, a classifier names the root cause, the agent picks one of 9 whitelisted fixes under guardrails, then verifies recovery over several healthy ticks.
- **See why:** every incident has a timeline, evidence, the local diagnosis next to an LLM second opinion, verification probes and an auto-written postmortem.

## Benchmark
From `eval/results.json` (300 fault scenarios + 30 fault-free, seed 7, model: trained). Reproduce with `npm run eval`.

| Recovery success | MTTR | Detection F1 | Root-cause accuracy |
|---|---|---|---|
| 100.0% | 21.9 s | 0.992 | 100.0% |

| Config | Detection F1 | False incidents / 1k service-ticks | MTTD | MTTR | Recovery | First-action success | RCA accuracy |
|---|---|---|---|---|---|---|---|
| A: rules only | 0.954 | 0.00 | 16.6 s | 22.2 s | 85.7% | 98.1% | 91.5% |
| B: rules + Isolation Forest | 0.992 | 0.01 | 12.5 s | 28.5 s | 92.0% | 82.0% | 92.0% |
| C: B + classifier diagnosis (learning on) | 0.992 | 0.01 | 12.5 s | 21.9 s | 100.0% | 98.3% | 100.0% |
| D: C with learning off | 0.992 | 0.01 | 12.5 s | 33.8 s | 100.0% | 62.0% | 100.0% |

What the ablations show:
- The Isolation Forest lifts detection F1 from 0.954 (rules only) to 0.992, mostly by catching gradual faults earlier (MTTD 16.6 s → 12.5 s).
- The classifier raises root-cause accuracy from 92.0% to 100.0% and recovery from 92.0% to 100.0%.
- Outcome learning lifts first-action success from 62.0% to 98.3% and cuts MTTR from 33.8 s to 21.9 s. The static runbook ranks a partial fix first for 5 faults on purpose; learning corrects it.

**Read these numbers honestly.** The platform is simulated and its fault signatures are cleaner than real systems, which is why the top numbers are near-perfect. The benchmark is useful for comparing designs (the ablations), not as a claim about production accuracy.

## Architecture
```mermaid
flowchart LR
  UI[Browser] -->|POST /api/tick every 5 s| API[Next.js API routes]
  GH[GitHub Actions, every 30 min] --> API
  API --> E[Tick engine]
  E --> S[Simulator] --> D[Detector: rules + Isolation Forest] --> A[Agent: diagnose · decide · recover · verify · learn]
  E --> DB[(Neon Postgres)]
  E -. after response .-> L[LLM router: Groq → Gemini → OpenRouter → offline]
```
More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/AGENT_DESIGN.md](docs/AGENT_DESIGN.md).

## How the agent decides
Fault probabilities blend the classifier (0.6) with rule votes (0.4). Each allowed action is scored by playbook prior × learned success rate, minus risk and cost. Guardrails: confidence threshold, approval for high-risk actions, cooldowns, a circuit breaker, max attempts and max concurrent recoveries. A fix counts only after 3 healthy ticks in a row, and a relapse within 75 s counts as a failure. Three modes: autonomous, supervised and observe-only.

## ML
Per-service Isolation Forest (anomaly) and logistic regression (fault type), trained with scikit-learn on 144,000 rows of simulated telemetry (`npm run dataset`, `ml/kaggle_train.py`). Models are exported to JSON and scored in TypeScript; a parity test checks they match scikit-learn within 1e-6. See [docs/MODEL_CARD.md](docs/MODEL_CARD.md).

## LLM design
- Used once per incident, after the response, as an advisory second opinion. It can't trigger actions.
- Groq → Gemini → OpenRouter → offline fallback; 80 calls/day global budget, per-sandbox limits, cache by signature.
- Evidence is wrapped as data, output is checked against a zod schema with enums, and invalid JSON gets one repair retry.

## Honest scope
- It runs on a **seeded simulation of an ML platform**, not real infrastructure. On a free serverless host nothing real can be restarted, and simulation makes accuracy measurable.
- The simulation advances while someone is watching; a scheduled job fast-forwards the public showcase.
- Not included: real Kubernetes/cloud actions, paging, multi-tenant auth.

## Run locally
```bash
npm install
cp .env.example .env.local   # all optional locally; without DATABASE_URL it uses an in-memory store
npm run dev                  # http://localhost:3000
npm test
```
Other commands: `npm run lint`, `npm run typecheck`, `npm run eval`, `npm run dataset`, `npm run db:push`, `npx tsx scripts/hash-password.ts "password"`.

## Tests
Vitest covers the simulator (determinism, every fault's symptoms and fix, relapses), ML parity, detection (latency and false alarms with trained and placeholder models), the agent end to end (every fault × service heals, modes, guardrails, learning), the LLM router with mocked fetch (fallback, repair, budget, cache, offline) and API routes (400/401/403/404/429, tick lock, catch-up cap). CI also runs a benchmark regression guard.

## Tech stack
Next.js 16 · React 19 · TypeScript · Tailwind CSS v4 · Recharts · Zod · Drizzle ORM · Neon Postgres · jose · bcryptjs · scikit-learn (Kaggle) · Groq / Gemini / OpenRouter · Vitest · GitHub Actions · Vercel

## License
MIT. See [LICENSE](LICENSE).
