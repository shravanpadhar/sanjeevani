"use client";
import { useState } from "react";
import { SERVICES, SERVICE_IDS } from "@/sim/catalog";
import { useApi } from "@/hooks/useApi";
import type { IncidentSummary } from "@/engine/snapshot";
import { Button, Card, ErrorState, LoadingState, PageHeader } from "@/components/ui";
import { IncidentFeed } from "@/components/dashboard/IncidentFeed";
import { WorldGate, useOnTick } from "@/components/WorldGate";

const STATUSES = ["", "diagnosing", "awaiting_approval", "recovering", "verifying", "resolved", "escalated"];

function List() {
  const [status, setStatus] = useState("");
  const [service, setService] = useState("");
  const [page, setPage] = useState(1);
  const q = new URLSearchParams({ status, service, page: String(page) }).toString();
  const { data, error, loading, reload } = useApi<{ items: IncidentSummary[]; total: number; pageSize: number; tick: number }>(`/api/incidents?${q}`);
  useOnTick(reload);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return (
    <div className="space-y-4">
      <PageHeader title="Incidents" subtitle={data ? `${data.total} incident(s) in your sandbox` : undefined} />
      <div className="flex flex-wrap gap-3">
        <label className="text-sm">
          <span className="mr-2 text-muted">Status</span>
          <select className="min-h-10 rounded-md border border-border bg-surface px-2" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s ? s.replace("_", " ") : "All"}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="mr-2 text-muted">Service</span>
          <select className="min-h-10 rounded-md border border-border bg-surface px-2" value={service} onChange={(e) => { setService(e.target.value); setPage(1); }}>
            <option value="">All</option>
            {SERVICE_IDS.map((s) => (
              <option key={s} value={s}>
                {SERVICES[s].name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Card>
        {loading && !data ? <LoadingState /> : error ? <ErrorState message={error.message} onRetry={reload} /> : <IncidentFeed items={data?.items ?? []} tick={data?.tick ?? 0} />}
      </Card>
      {pages > 1 && (
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            Previous
          </Button>
          <span className="num text-sm text-muted">
            Page {page} / {pages}
          </span>
          <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
            Next
          </Button>
        </div>
      )}
    </div>
  );
}

export default function IncidentsPage() {
  return (
    <WorldGate>
      <List />
    </WorldGate>
  );
}
