# Design decisions

Each entry: what changed, and why.

## Stack
- **Next.js 16 / React 19 / Zod 4 / Tailwind v4.** Chosen as the latest stable releases at build time. `params` in route handlers and pages is a Promise (Next 15+ API).
- **No shadcn/ui.** A small hand-written set of accessible components lives in `src/components/ui.tsx` (Button, Card, Badge, states, tiles). It avoids the CLI copy-in step and extra Radix dependencies; nothing in the UI needs a complex primitive (no menus, dialogs or comboboxes).
- **In-memory repo for local dev.** If `DATABASE_URL` is unset, `getRepo()` returns `MemoryRepo`, so `npm run dev` works with no accounts. In production, env validation requires `DATABASE_URL`, `SESSION_SECRET` and `CRON_SECRET` unless `SANJEEVANI_ALLOW_MEMORY=1`.
- **Free-tier limits were not rechecked online** during the build. The router keeps conservative defaults (80 calls/day global, 8/day and 4/min per world), which survive the reported Groq cut to 100 RPD. Check the providers' limit pages before going live and note the numbers here.
- **LLM models chosen by test, 18 Dec 2026.** Each candidate got the real RCA prompt for 5 simulated incidents (bad deploy, data drift, rate limit, cost spike, stale features); scored on valid JSON, correct fault and latency:
  - Groq `openai/gpt-oss-20b` (primary): 5/5 correct, median 0.7 s. `openai/gpt-oss-120b` (postmortems): 4/5, 1.0 s. `qwen/qwen3.8-27b` hit 429s.
  - Gemini `gemini-3.1-flash-lite`: 4/5, 1.5 s. The larger Flash models (3.5, 3.8, flash-latest) timed out at 12 s or returned 503 on the free tier.
  - OpenRouter `z-ai/glm-5.3:free`: 5/5, 4.8 s, but only with `reasoning: { effort: "low", exclude: true }`, which the router now sends on OpenRouter calls. Without it every free reasoning model returned no JSON. Nemotron models timed out or returned empty text; Gemma was rate limited.

## Simulator
- Faults ramp over **2–4 ticks** (first draft: 2–6) and the slow faults move faster (memory leak and stale features accumulate `6 + 2×severity` per tick), so detection fits within a few ticks.
- AR noise is `0.5×prev + 0.85×sd×gauss` with 2 % one-tick blips (factors latency 1.2–1.45×, CPU 1.1–1.25×). The first version had stronger autocorrelation, which looked like a sustained anomaly to the Isolation Forest.
- Baselines come from catalog normal ranges, not from the first 30 healthy ticks (simpler and deterministic).
- Ground truth "anomalous" starts once a fault reaches half strength. Earlier ticks are physically indistinguishable from noise, and labelling them anomalous only taught the model noise.

## ML
- Model features exclude `up`, `dependency_ok`, `rps`, `latency_slope_10`, `err_mean_5` and `latency_z` (`MODEL_EXCLUDED` in `src/ml/features.ts`). Binary and trend features saturated the novelty Isolation Forest; rules already cover them.
- Models in `ml/exports/` were produced by `ml/train_local.py`, which runs `ml/kaggle_train.py` **unchanged** with local paths (`model_card.trained_on` says so). Rerun on Kaggle and replace the files to get the public notebook link.
- The inference-api `cpu_saturation` class has 0 rows in the classifier's test split (episodes are split 70/15/15 and that combination was rare). Accuracy for that class comes from the benchmark, not the model card.

## Detection
- **Anomaly-only signals need corroboration**: the service must be `degraded`/`down` (a metric outside its normal range) for the Isolation Forest alone to raise a signal. Without it, the model flagged about 1–2 % of healthy service-ticks; with it, 0 false signals in 3×5,000 healthy ticks.
- Detection latency test: sudden faults ≤ 4 ticks; gradual faults (memory leak, data drift, stale features) ≤ 6 ticks, because they build up by design.

## Agent
- Verification and relapse checks use **current health** (status + rules), not trend features: after a restart the 10-tick slopes still look abnormal for a while and caused false relapses.
- Verification **fails early after 5 unhealthy probes in a row** instead of waiting the full timeout, so a partial fix doesn't burn the whole window.
- After resolution there is a **watch window of 15 ticks** (75 s). A relapse inside it reopens the incident and records a failure; success is recorded for learning only when the watch window ends cleanly.
- **Relapse vs a new fault.** If symptoms return during the watch window, the agent re-diagnoses first. When the new diagnosis confidently names a different fault, the earlier fix is recorded as a success and the new problem gets its own incident; only matching or ambiguous symptoms count as a relapse. Without this, an unrelated fault (found in live testing: a crash right after a data-drift fix) taught the agent that the successful retrain had failed.
- Playbook priors are **deliberately imperfect** for 5 faults (memory leak, latency spike, cost spike, provider rate limit, data drift): they rank a partial fix first. This is what the learning ablation (C vs D) measures.
- Incidents store an extra `agent` jsonb column (attempts, verify state, llmNote) so a world can resume between serverless invocations.

## Benchmark
- Detection precision/recall are scored on an **observe-only** run of each scenario, so they don't depend on how quickly the agent fixes things (an agent fix shortens the anomalous window). Recovery, MTTR and RCA are scored on the autonomous run.
- In config A (rules only) the diagnosis uses rule votes only (no classifier), smoothed.
- Smoke runs (`--scenarios N` with `--check`) don't overwrite the committed `eval/results.json`.
- The headline numbers are near-perfect because the simulator's faults have clean, separable signatures. This is stated in the README; the ablations are the interesting part.
