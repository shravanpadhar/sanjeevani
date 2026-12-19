"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { api, useApi, type ApiError } from "@/hooks/useApi";
import { Badge, Button, Card, CardTitle, ErrorState, LoadingState, MetricTile, PageHeader } from "@/components/ui";
import { useToast } from "@/components/toast";

type Overview = {
  store: string;
  worlds: { visitors: number; showcase: number };
  llm: { budget: number; usage: { provider: string; calls: number; errors: number; tokensIn: number; tokensOut: number }[]; providers: { id: string; label: string; configured: boolean; model: string | null; cooling: boolean; lastError: string | null }[] };
  incidentsToday: number;
  errorsToday: number;
  audit: { id: number; at: string; actor: string; action: string }[];
};

export default function AdminPage() {
  const router = useRouter();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<Overview>("/api/admin/overview");
  useEffect(() => {
    if (error?.status === 403) router.replace("/admin/login");
  }, [error, router]);
  if (loading || error?.status === 403) return <LoadingState />;
  if (error || !data) return <ErrorState message={error?.message ?? "Failed"} onRetry={reload} />;
  const used = data.llm.usage.reduce((a, u) => a + u.calls, 0);
  async function resetLearning() {
    if (!confirm("Reset all learned action statistics? This cannot be undone.")) return;
    try {
      await api("/api/admin/reset-learning", { method: "POST" });
      toast("Learning reset.", "success");
    } catch (e) {
      toast((e as ApiError).message, "error");
    }
  }
  async function logout() {
    await api("/api/auth/logout", { method: "POST" }).catch(() => null);
    router.replace("/");
  }
  return (
    <div className="space-y-4">
      <PageHeader
        title="Admin"
        subtitle={`Store: ${data.store}`}
        actions={
          <>
            <Button variant="danger" onClick={resetLearning}>
              Reset learning
            </Button>
            <Button variant="secondary" onClick={logout}>
              Log out
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricTile label="Visitor worlds" value={String(data.worlds.visitors)} />
        <MetricTile label="LLM calls today" value={`${used} / ${data.llm.budget}`} />
        <MetricTile label="Incidents today" value={String(data.incidentsToday)} />
        <MetricTile label="LLM errors today" value={String(data.errorsToday)} />
      </div>
      <Card>
        <CardTitle className="mb-2">LLM providers</CardTitle>
        <ul className="space-y-2 text-sm">
          {data.llm.providers.map((p) => {
            const u = data.llm.usage.find((x) => x.provider === p.id);
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-2">
                <span className="w-24 font-medium">{p.label}</span>
                {p.configured ? <Badge tone="healthy">configured</Badge> : <Badge>not configured</Badge>}
                {p.model && <span className="num text-xs text-muted">{p.model}</span>}
                {p.cooling && <Badge tone="degraded">cooling (429)</Badge>}
                {p.lastError === "MODEL_NOT_FOUND" && <Badge tone="down">model not found: update the model env var</Badge>}
                {p.lastError && p.lastError !== "MODEL_NOT_FOUND" && <Badge tone="down">{p.lastError}</Badge>}
                <span className="num ml-auto text-xs">
                  {u?.calls ?? 0} calls · {u?.errors ?? 0} errors · {(u?.tokensIn ?? 0) + (u?.tokensOut ?? 0)} tokens
                </span>
              </li>
            );
          })}
        </ul>
      </Card>
      <Card>
        <CardTitle className="mb-2">Audit log</CardTitle>
        <ul className="num max-h-80 space-y-1 overflow-y-auto text-xs">
          {data.audit.map((a) => (
            <li key={a.id}>
              {new Date(a.at).toLocaleString()} · {a.actor} · {a.action}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
