# Progress

## Done (verified locally, 2026-12-18)
- Phases 1–12 are implemented: simulator, ML (trained models in `ml/exports/`), detection, agent, Postgres + in-memory repos, tick engine, LLM router, 26 API routes, all pages, benchmark, docs, CI workflows, `vercel.json`.
- `npm run lint`: clean. `npm run typecheck`: clean. `npm test`: 118/118 pass (simulator, ML parity, detector, agent end to end, LLM router with mocked fetch, API routes).
- `npm run eval`: 300 + 30 scenarios in about 50 s; `eval/results.json` and `eval/REPORT.md` committed. README numbers are generated from that file.
- Dev server (in-memory store, no LLM keys): the guided demo heals all 3 services within about 2 simulated minutes; every page renders; no horizontal overflow at 375 px.
- Deviations are logged in `docs/DECISIONS.md`.

## Verified with real accounts (2026-12-18)
- Neon: `drizzle-kit push` created the tables; `/api/health` reports `db: up, store: postgres`; the guided demo heals all 3 services on Postgres.
- LLM: Groq explained all 3 demo incidents (agreed with the local diagnosis) and wrote the postmortems. Models picked by a live test (see docs/DECISIONS.md).
- Fixed on the way: a fresh tab could create two worlds at once (client now shares one request), and each tick dropped its leftover time (now carried over).

## Not verified yet (needs a deploy)
- Gemini and OpenRouter through the app's fallback path (both answered correctly in the direct model test).
- Tick latency on Vercel. From a local PC each tick takes about 2–4 s because every query crosses to Neon's region; on Vercel in the same region it should be far lower.
- Production build on Vercel, GitHub Actions runs, the daily cleanup cron, and the post-deploy checklist below.
- Models were trained with `ml/train_local.py`. Rerun `ml/kaggle_train.py` on Kaggle for the public notebook link.

## Post-deploy checklist
- `/api/health` returns `db: up`.
- The guided demo heals all 3 services.
- An incident shows an LLM explanation.
- `/eval` shows the benchmark numbers.
- `/admin` login works.
- `curl -I` on the site shows the security headers.
- The `showcase` GitHub workflow runs green once (run it manually).
