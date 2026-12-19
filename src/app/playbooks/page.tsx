"use client";
import { ACTIONS, type ActionId } from "@/sim/catalog";
import type { ActionStat } from "@/agent/types";
import { useApi } from "@/hooks/useApi";
import { Badge, Card, ErrorState, LoadingState, PageHeader } from "@/components/ui";
import { faultName } from "@/components/dashboard/IncidentFeed";

type PB = { fault: string; label: string; ranked: { action: ActionId; prior: number; risk: string }[] };

export default function PlaybooksPage() {
  const { data, error, loading, reload } = useApi<{ stats: ActionStat[]; playbook: PB[] }>("/api/playbooks");
  if (loading) return <LoadingState />;
  if (error || !data) return <ErrorState message={error?.message ?? "Failed"} onRetry={reload} />;
  const stat = (f: string, a: string) => data.stats.find((s) => s.faultType === f && s.action === a);
  return (
    <div className="space-y-4">
      <PageHeader title="Playbooks" subtitle="The static runbook prior, and what the agent has learned from outcomes across every sandbox." />
      <div className="grid gap-3 md:grid-cols-2">
        {data.playbook.map((p) => (
          <Card key={p.fault}>
            <h2 className="mb-2 font-semibold">{faultName(p.fault)}</h2>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th className="py-1 font-normal">Action</th>
                  <th className="font-normal">Prior</th>
                  <th className="font-normal">Learned success</th>
                </tr>
              </thead>
              <tbody>
                {p.ranked.map((r) => {
                  const s = stat(p.fault, r.action);
                  const n = s ? s.successes + s.failures : 0;
                  const rate = s ? (s.successes + 1) / (n + 2) : 0.5;
                  return (
                    <tr key={r.action} className="border-t border-border">
                      <td className="py-1.5">
                        {ACTIONS[r.action].label} {r.risk !== "low" && <Badge tone={r.risk === "high" ? "down" : "degraded"}>{r.risk}</Badge>}
                      </td>
                      <td className="num">{r.prior.toFixed(2)}</td>
                      <td>
                        <div className="flex items-center gap-2">
                          <span className="h-2 w-20 rounded bg-border" aria-hidden>
                            <span className="block h-2 rounded bg-primary" style={{ width: `${Math.round(rate * 100)}%` }} />
                          </span>
                          <span className="num text-xs">
                            {Math.round(rate * 100)}% <span className="text-muted">({s?.successes ?? 0}✓ {s?.failures ?? 0}✗)</span>
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        ))}
      </div>
    </div>
  );
}
