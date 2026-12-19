import Link from "next/link";
import type { IncidentSummary } from "@/engine/snapshot";
import { FAULTS, SERVICES, type FaultId } from "@/sim/catalog";
import { Badge, EmptyState, IncidentStatusBadge } from "@/components/ui";
import { fmtSeconds } from "@/lib/format";

export const faultName = (f: string | null) => (f && f in FAULTS ? FAULTS[f as FaultId].label : f ?? "Unknown");

export function IncidentRow({ i, tick }: { i: IncidentSummary; tick: number }) {
  const dur = i.resolvedTick !== null ? (i.resolvedTick - i.detectedTick) * 5 : (tick - i.detectedTick) * 5;
  return (
    <li className="border-b border-border py-3 last:border-0">
      <Link href={`/incidents/${i.id}`} className="block rounded hover:bg-bg">
        <div className="flex flex-wrap items-center gap-2">
          <IncidentStatusBadge status={i.status} />
          <span className="font-medium">{SERVICES[i.serviceId].name}</span>
          <span className="text-muted">·</span>
          <span>{faultName(i.fault)}</span>
          {i.confidence !== null && <span className="num text-xs text-muted">{Math.round(i.confidence * 100)}%</span>}
          {i.llm === "agree" && <Badge tone="accent">AI agrees</Badge>}
          {i.llm === "disagree" && <Badge tone="accent">AI disagrees</Badge>}
          {i.llm === "local" && <Badge>Local analysis</Badge>}
          <span className="num ml-auto text-xs text-muted">
            {i.resolvedTick !== null ? `MTTR ${fmtSeconds(dur)}` : `${fmtSeconds(dur)} open`}
          </span>
        </div>
        {i.lastEvent && <p className="mt-1 line-clamp-1 text-xs text-muted">{i.lastEvent}</p>}
      </Link>
    </li>
  );
}

export function IncidentFeed({ items, tick }: { items: IncidentSummary[]; tick: number }) {
  if (!items.length)
    return (
      <EmptyState>
        No incidents yet.{" "}
        <Link href="/chaos" className="font-medium text-primary underline">
          Break something in the Chaos Lab →
        </Link>
      </EmptyState>
    );
  return (
    <ul aria-label="Incident feed">
      {items.map((i) => (
        <IncidentRow key={i.id} i={i} tick={tick} />
      ))}
    </ul>
  );
}
