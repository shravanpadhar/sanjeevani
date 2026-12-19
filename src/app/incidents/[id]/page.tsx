"use client";
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SERVICES } from "@/sim/catalog";
import type { Incident, SimilarIncident } from "@/agent/types";
import { api, useApi, type ApiError } from "@/hooks/useApi";
import { Badge, Button, Card, CardTitle, ErrorState, IncidentStatusBadge, LoadingState } from "@/components/ui";
import { ActionList, DiagnosisCompare, EvidenceList, PostmortemCard, SimilarList, Timeline } from "@/components/incidents/IncidentParts";
import { WorldGate } from "@/components/WorldGate";
import { faultName } from "@/components/dashboard/IncidentFeed";
import { useToast } from "@/components/toast";
import { fmtSeconds } from "@/lib/format";

type Detail = { incident: Incident; similar: SimilarIncident[]; tick: number };

function View({ id }: { id: string }) {
  const toast = useToast();
  const { data, error, loading, reload } = useApi<Detail>(`/api/incidents/${id}`);
  const [busy, setBusy] = useState(false);
  const inc = data?.incident;
  const open = inc && !["resolved", "escalated", "rejected"].includes(inc.status);

  useEffect(() => {
    if (!open && inc?.llmNote?.status !== "pending") return;
    const t = setInterval(reload, 5000);
    return () => clearInterval(t);
  }, [open, inc?.llmNote?.status, reload]);

  if (error?.status === 404) notFound();
  if (loading && !data) return <LoadingState />;
  if (error || !inc) return <ErrorState message={error?.message ?? "Not found"} onRetry={reload} />;

  async function act(kind: "approve" | "reject" | "resolve" | "explain") {
    setBusy(true);
    try {
      await api(`/api/incidents/${id}/${kind}`, { method: "POST" });
      toast(kind === "explain" ? "LLM asked." : `Done: ${kind}.`, "success");
      await reload();
    } catch (e) {
      toast((e as ApiError).message, "error");
    } finally {
      setBusy(false);
    }
  }

  const mttd = (inc.detectedTick - inc.detection.firstRawTick + 1) * 5;
  const mttr = inc.resolvedTick !== null ? (inc.resolvedTick - inc.detectedTick) * 5 : null;
  return (
    <div className="space-y-4">
      <Link href="/incidents" className="text-sm text-primary underline">
        ← All incidents
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">
          {SERVICES[inc.serviceId].name}: {faultName(inc.finalFault)}
        </h1>
        <IncidentStatusBadge status={inc.status} />
        {inc.groundTruth && (
          <Badge tone={inc.groundTruth === inc.finalFault ? "healthy" : "degraded"}>
            ground truth: {inc.groundTruth === "none" ? "false alarm" : faultName(inc.groundTruth)}
          </Badge>
        )}
      </div>
      <p className="num text-sm text-muted">
        Detected at {inc.detectedTick * 5}s · MTTD {fmtSeconds(mttd)} · MTTR {fmtSeconds(mttr)} · attempts {inc.attempts}
      </p>
      {inc.status === "awaiting_approval" && (
        <Card className="border-accent">
          <p className="mb-2 font-medium">The agent is waiting for you.</p>
          <p className="mb-3 text-sm text-muted">{inc.actions.at(-1)?.reason}</p>
          <div className="flex gap-2">
            <Button onClick={() => act("approve")} disabled={busy}>
              Approve
            </Button>
            <Button variant="secondary" onClick={() => act("reject")} disabled={busy}>
              Reject
            </Button>
          </div>
        </Card>
      )}
      {(inc.status === "escalated" || inc.status === "diagnosing") && (
        <Card className={inc.status === "escalated" ? "border-down" : ""}>
          <p className="mb-2 text-sm">{inc.status === "escalated" ? "Escalated to a human. Fix it by hand, then mark it resolved." : "Want to step in?"}</p>
          <Button variant="secondary" onClick={() => act("resolve")} disabled={busy}>
            Mark resolved (human fix)
          </Button>
        </Card>
      )}
      <Card>
        <CardTitle className="mb-3">Diagnosis</CardTitle>
        <DiagnosisCompare inc={inc} onExplain={() => act("explain")} explaining={busy} />
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle className="mb-3">Timeline</CardTitle>
          <Timeline events={inc.events} />
        </Card>
        <div className="space-y-4">
          <Card>
            <CardTitle className="mb-3">Evidence</CardTitle>
            <EvidenceList inc={inc} />
          </Card>
          <Card>
            <CardTitle className="mb-3">Similar past incidents</CardTitle>
            <SimilarList items={data?.similar ?? []} />
          </Card>
        </div>
      </div>
      <Card>
        <CardTitle className="mb-3">Actions and verification</CardTitle>
        <ActionList actions={inc.actions} />
      </Card>
      <PostmortemCard text={inc.postmortem} />
    </div>
  );
}

export default function IncidentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <WorldGate>
      <View id={id} />
    </WorldGate>
  );
}
