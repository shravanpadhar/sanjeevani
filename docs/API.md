# API

Base: the app's origin. Every response uses the envelope `{ ok: true, data }` or `{ ok: false, error: { code, message } }`. Inputs are validated with zod (bad input → 400 `BAD_REQUEST`). Every route runs on the Node.js runtime.

World-owner routes use the httpOnly `sid` cookie set by `POST /api/world`; a visitor can only reach their own world (another world's incident → 404). Admin routes need the `admin` cookie (403 otherwise). Cron routes need `Authorization: Bearer $CRON_SECRET` (401 otherwise).


| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/api/health` | public | `{ ok, db: 'up'|'down', version }` |
| POST | `/api/world` | public | Create or resume the visitor world (sets httpOnly `sid` cookie). Returns snapshot. |
| POST | `/api/world/reset` | world owner | New seed, clean state (learning stats stay global) |
| POST | `/api/tick` | world owner | Advance at most `min(elapsed/5s, 12)` steps; returns snapshot. Rate limit 30/min per world. |
| GET | `/api/state` | world owner | Snapshot without stepping (used on first paint) |
| POST | `/api/chaos` | world owner | `{ serviceId, fault }`. Rate limit 10 per 10 min per world. |
| POST | `/api/chaos/demo` | world owner | Guided demo: `crash` on llm-gateway, `memory_leak` on inference-api, `bad_deploy` on inference-api 6 ticks later... (Section 9 lists the exact script) |
| DELETE | `/api/chaos` | world owner | Clear all faults (cheat button for the demo) |
| GET | `/api/incidents?status=&page=` | world owner | Paginated list (20/page) |
| GET | `/api/incidents/:id` | world owner | Full incident + actions + events + similar incidents |
| POST | `/api/incidents/:id/approve` | world owner | Approve the proposed action (supervised / high-risk) |
| POST | `/api/incidents/:id/reject` | world owner | Reject; the agent proposes the next action or escalates |
| POST | `/api/incidents/:id/resolve` | world owner | Human marks escalated incident resolved |
| POST | `/api/incidents/:id/explain` | world owner | Ask the LLM now (budgeted; returns cached result if present) |
| GET / PUT | `/api/agent/settings` | world owner | Mode + guardrails (bounded by zod; e.g. confidence 0.5–0.95) |
| GET | `/api/playbooks` | public | Global `action_stats` + static playbook |
| GET | `/api/reports?scope=world|showcase` | world owner / public | MTTD, MTTR, success %, per-action stats |
| GET | `/api/reports/export` | world owner | CSV of incidents |
| GET | `/api/eval` | public | Contents of `eval/results.json` |
| GET | `/api/showcase` | public | Read-only snapshot + last-24h stats of the showcase world (landing page) |
| POST | `/api/auth/login` | public | `{ email, password }` → admin cookie. Rate limit 5 per 15 min per IP. |
| POST | `/api/auth/logout` | admin | Clear cookie |
| GET | `/api/auth/me` | any | `{ role: 'visitor' | 'admin' }` |
| GET | `/api/admin/overview` | admin | World count, LLM usage today, incidents today, errors |
| POST | `/api/admin/reset-learning` | admin | Zero `action_stats` (audited) |
| POST | `/api/cron/showcase` | Bearer `CRON_SECRET` | Fast-forward the showcase world 60 ticks with random faults; run cleanup |

## Rate limits (429 with `Retry-After`)
| What | Limit |
|---|---|
| tick | 30 / min / world |
| chaos | 10 / 10 min / world |
| explain | 8 / day / world (plus the global LLM budget) |
| login | 5 / 15 min / IP |
| world creation | 10 / hour / IP |

## Examples
```bash
curl -s -c jar -X POST http://localhost:3000/api/world
curl -s -b jar -X POST http://localhost:3000/api/chaos -H 'content-type: application/json' -d '{"serviceId":"llm-gateway","fault":"crash"}'
curl -s -b jar -X POST http://localhost:3000/api/tick
curl -s -b jar "http://localhost:3000/api/incidents?status=resolved"
```
