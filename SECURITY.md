# Security policy

## Reporting a problem
Please open a private security advisory on GitHub (Security → Report a vulnerability) instead of a public issue. Include steps to reproduce. You'll get a reply within 7 days.

## Scope
In scope: the deployed app and this repository (API routes, auth, rate limits, LLM prompt handling, secrets handling).
Out of scope: the simulated platform itself (it is a simulation; "breaking" it is the point), denial of service through volume, and third-party providers (Vercel, Neon, Groq, Google, OpenRouter).

## What the app does to stay safe
- Secrets live only in server code (`src/lib/env.ts`, `server-only`); nothing secret is `NEXT_PUBLIC_`.
- zod validation on every route; world-scoped queries filter by the cookie's world id, never the request body.
- Admin: bcrypt (cost 12), JWT cookie (httpOnly, SameSite=Strict, 8 h), login rate limit 5/15 min/IP, generic error.
- Rate limits on tick, chaos, explain, login and world creation; caps on visitor worlds; daily LLM budget.
- CSP and security headers in `next.config.ts`.
- LLM output is schema-checked and advisory only: it cannot trigger actions.
