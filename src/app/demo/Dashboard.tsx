"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Zap } from "lucide-react";
import { useWorld } from "@/hooks/useWorld";
import { api, ApiError } from "@/hooks/useApi";
import { SERVICE_IDS, SERVICES, type ServiceId } from "@/sim/catalog";
import type { Snapshot } from "@/engine/snapshot";
import { ServiceCard } from "@/components/dashboard/ServiceCard";
import { PipelineSteps } from "@/components/dashboard/PipelineSteps";
import { MetricChart } from "@/components/dashboard/MetricChart";
import { IncidentFeed, faultName } from "@/components/dashboard/IncidentFeed";
import { Badge, Button, Card, CardTitle, ErrorState, LinkButton, PageHeader, Skeleton } from "@/components/ui";
import { GuidedDemo } from "@/components/chaos/GuidedDemo";
import { useToast } from "@/components/toast";
import { fmtSeconds } from "@/lib/format";

const MODE_LABEL = { autonomous: "Autonomous", supervised: "Supervised", observe: "Observe-only" } as const;

export function Dashboard() {
  const w = useWorld();
  const params = useSearchParams();
  const toast = useToast();
  const [selected, setSelected] = useState<ServiceId>("inference-api");
  const [guided, setGuided] = useState(false);
  const [announce, setAnnounce] = useState("");
  const guidedStarted = useRef(false);
  const seen = useRef<Map<string, string>>(new Map());

  // Start the guided demo once the sandbox exists.
  useEffect(() => {
    if (params.get("guided") !== "1" || !w.snapshot || guidedStarted.current) return;
    guidedStarted.current = true;
    api<{ snapshot: Snapshot }>("/api/chaos/demo", { method: "POST" })
      .then((r) => {
        w.setSnapshot(r.snapshot);
        setGuided(true);
        w.refresh();
      })
      .catch((e: ApiError) => toast(e.status === 429 ? `Easy there, you can inject again in ${e.retryAfter ?? 60} s.` : e.message, "error"));
  }, [params, w, toast]);

  // Polite announcements: new incidents and recoveries only.
  useEffect(() => {
    if (!w.snapshot) return;
    const msgs: string[] = [];
    for (const i of w.snapshot.incidents) {
      const prev = seen.current.get(i.id);
      if (prev === undefined && seen.current.size > 0) msgs.push(`New incident on ${SERVICES[i.serviceId].name}`);
      if (prev && prev !== "resolved" && i.status === "resolved") msgs.push(`${SERVICES[i.serviceId].name} recovered`);
      seen.current.set(i.id, i.status);
    }
    if (seen.current.size === 0) seen.current.set("_", "x");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (msgs.length) setAnnounce(msgs.join(". "));
  }, [w.snapshot]);

  const s = w.snapshot;
  if (!s) {
    return (
      <div>
        <PageHeader title="Live dashboard" subtitle={w.waking ? "Waking up the database…" : "Starting your sandbox…"} />
        {w.error && <ErrorState message={`${w.error}. Retrying in ${w.retryIn ?? 5} s.`} onRetry={w.retry} />}
        <div className="grid gap-3 md:grid-cols-3">
          {[0, 1, 2].map((k) => (
            <Skeleton key={k} className="h-44" />
          ))}
        </div>
        <Skeleton className="mt-4 h-20" />
      </div>
    );
  }
  const svc = s.services[selected];
  const open = s.incidents.filter((i) => i.status !== "resolved");

  return (
    <div className="space-y-4">
      <div aria-live="polite" className="sr-only">
        {announce}
      </div>
      <PageHeader
        title="Live dashboard"
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone="primary">Mode: {MODE_LABEL[s.mode]}</Badge>
            <span className="num">t = {fmtSeconds(s.seconds)}</span>
            {w.syncing && (
              <span className="flex items-center gap-1 text-xs">
                <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-accent" aria-hidden /> syncing
              </span>
            )}
            {s.chaos.length > 0 && <Badge tone="down">{s.chaos.length} fault(s) injected</Badge>}
          </span>
        }
        actions={
          <LinkButton href="/chaos">
            <Zap size={16} aria-hidden /> Break something
          </LinkButton>
        }
      />
      {w.error && <ErrorState message={`Connection lost, retrying in ${w.retryIn ?? 0} s`} onRetry={w.retry} />}
      {guided && <GuidedDemo onClose={() => setGuided(false)} firstIncident={open[0]?.id ?? s.incidents[0]?.id} />}

      <div className="grid gap-3 md:grid-cols-3">
        {SERVICE_IDS.map((id) => (
          <ServiceCard key={id} svc={s.services[id]} selected={id === selected} onSelect={() => setSelected(id)} />
        ))}
      </div>

      <Card>
        <CardTitle className="mb-3">Agent pipeline</CardTitle>
        <PipelineSteps active={s.pipeline.active} current={s.pipeline.current} />
      </Card>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <CardTitle>Charts</CardTitle>
            <div role="tablist" aria-label="Service" className="ml-auto flex gap-1">
              {SERVICE_IDS.map((id) => (
                <Button key={id} role="tab" aria-selected={id === selected} size="sm" variant={id === selected ? "primary" : "secondary"} onClick={() => setSelected(id)}>
                  {SERVICES[id].name}
                </Button>
              ))}
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <MetricChart service={selected} metric="latency_p95_ms" history={svc.history} />
            <MetricChart service={selected} metric="error_rate" history={svc.history} color="var(--down)" />
            <MetricChart service={selected} metric={svc.keyMetric} history={svc.history} color="var(--accent)" />
            <MetricChart service={selected} metric={selected === "inference-api" ? "mem_pct" : selected === "llm-gateway" ? "cost_per_min" : "job_fail_rate"} history={svc.history} color="var(--recovering)" />
          </div>
        </Card>
        <Card className="lg:col-span-2">
          <div className="mb-2 flex items-center justify-between">
            <CardTitle>Incidents</CardTitle>
            <Link href="/incidents" className="text-xs text-primary underline">
              All incidents
            </Link>
          </div>
          <IncidentFeed items={s.incidents} tick={s.tick} />
          {open.some((i) => i.status === "awaiting_approval") && (
            <p className="mt-3 text-xs text-accent">
              {open.filter((i) => i.status === "awaiting_approval").map((i) => faultName(i.fault)).join(", ")} waiting for you on the{" "}
              <Link href="/agent" className="underline">
                Agent page
              </Link>
              .
            </p>
          )}
        </Card>
      </div>
    </div>
  );
}
