# Agent design

Status machine: `detected → diagnosing → (awaiting_approval) → recovering → verifying → resolved` with `escalated` and `rejected` as other ends. After `resolved` a 15-tick watch window looks for relapse.

1. **Detect.** A service signals when a rule fires, or when the Isolation Forest score is over threshold *and* the service is degraded/down, for 2 ticks in a row.
2. **Collect.** Last 20 points, rule hits, recent logs, recent deploys/config changes, the anomaly score and top deviating features.
3. **Diagnose.** Fault probabilities = 0.6 × classifier + 0.4 × rule votes (a deploy in the last 10 ticks adds a vote for `bad_deploy`). Top 3 kept with evidence. Similar past incidents are retrieved by feature signature.
4. **Decide.** Each allowed action is scored: `prior(playbook) × learned success rate (Laplace) − risk penalty − cost`. Guardrails filter: cooldown per action+service, circuit breaker (3 failures in 50 ticks → off for 50), max concurrent recoveries, max attempts.
5. **Approve or act.** Supervised mode always asks. Autonomous mode asks when confidence < threshold or the action is high-risk with confidence < 0.8. Observe-only never acts.
6. **Recover.** The action takes `durationTicks` to land.
7. **Verify.** Needs `verifyTicks` healthy probes in a row (no rule hits, status healthy). Fails after 5 unhealthy probes in a row or the timeout. On failure, the next-best action is tried; after max attempts, escalate.
8. **Learn.** A failure is recorded immediately; a success only after the watch window ends with no relapse. Stats are global (shared across sandboxes).
9. **Explain.** A template postmortem is written at close. If an LLM is available and the budget allows, it gives a second opinion on the root cause and rewrites the postmortem.
