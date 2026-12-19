"use client";
import { useApi } from "@/hooks/useApi";
import type { Snapshot } from "@/engine/snapshot";
import type { Report } from "@/engine/reports";
import { IncidentFeed } from "@/components/dashboard/IncidentFeed";
import { LoadingState, StatusBadge } from "@/components/ui";
import { SERVICE_IDS } from "@/sim/catalog";
import { fmtPct, fmtSeconds } from "@/lib/format";

export function ShowcaseFeed() {
  const { data, error, loading } = useApi<{ snapshot: Snapshot; stats24h: Report }>("/api/showcase");
  if (loading) return <LoadingState label="Loading the showcase…" />;
  if (error || !data) return <p className="mt-3 text-sm text-muted">The showcase world is asleep right now. Try the live demo instead.</p>;
  const s = data.snapshot;
  return (
    <div className="mt-3 space-y-3">
      <div className="flex flex-wrap gap-2">
        {SERVICE_IDS.map((id) => (
          <span key={id} className="flex items-center gap-1 text-sm">
            {s.services[id].name} <StatusBadge status={s.services[id].status} />
          </span>
        ))}
      </div>
      <p className="num text-xs text-muted">
        {data.stats24h.incidents} incidents · success {fmtPct(data.stats24h.successRate)} · MTTR {fmtSeconds(data.stats24h.mttrSeconds)}
      </p>
      <div className="rounded-lg border border-border bg-surface px-3">
        <IncidentFeed items={s.incidents.slice(0, 5)} tick={s.tick} />
      </div>
    </div>
  );
}
