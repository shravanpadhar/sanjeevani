"use client";
import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { FlaskConical, Trash2, Play } from "lucide-react";
import { FAULTS, FAULT_IDS, SERVICES, SERVICE_IDS, type FaultId, type ServiceId } from "@/sim/catalog";
import { api, useApi, type ApiError } from "@/hooks/useApi";
import type { Snapshot } from "@/engine/snapshot";
import { Badge, Button, Card, CardTitle, PageHeader, StatusBadge } from "@/components/ui";
import { WorldGate, useOnTick } from "@/components/WorldGate";
import { useToast } from "@/components/toast";

function Lab() {
  const toast = useToast();
  const router = useRouter();
  const { data, setData } = useApi<{ snapshot: Snapshot }>("/api/state");
  const [busy, setBusy] = useState<string | null>(null);
  const snap = data?.snapshot;
  useOnTick(useCallback((snapshot: Snapshot) => setData({ snapshot }), [setData]));

  async function run(key: string, fn: () => Promise<{ snapshot: Snapshot }>, okMsg: string) {
    setBusy(key);
    try {
      const r = await fn();
      setData({ snapshot: r.snapshot });
      toast(okMsg, "success");
    } catch (e) {
      const err = e as ApiError;
      toast(err.status === 429 ? `Easy there, you can inject again in ${err.retryAfter ?? 60} s.` : err.message, "error");
    } finally {
      setBusy(null);
    }
  }
  const inject = (serviceId: ServiceId, fault: FaultId) =>
    run(`${serviceId}:${fault}`, () => api("/api/chaos", { method: "POST", body: JSON.stringify({ serviceId, fault }) }), `Injected ${FAULTS[fault].label} on ${SERVICES[serviceId].name}. Watch the dashboard.`);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Chaos Lab"
        subtitle="Break any service and watch the agent heal it. Only realistic service × fault combinations are enabled."
        actions={
          <Button variant="secondary" disabled={busy !== null} onClick={() => run("clear", () => api("/api/chaos", { method: "DELETE" }), "All faults cleared.")}>
            <Trash2 size={16} aria-hidden /> Clear all faults
          </Button>
        }
      />
      <Card className="border-accent">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex-1">
            <CardTitle>Guided demo</CardTitle>
            <p className="text-muted">Crash the LLM gateway, leak memory on the inference API, then stale the feature pipeline. Finishes in about 60–90 s.</p>
          </div>
          <Button onClick={() => router.push("/demo?guided=1")}>
            <Play size={16} aria-hidden /> Run guided demo
          </Button>
        </div>
      </Card>
      {snap && (
        <div className="flex flex-wrap gap-3 text-sm">
          {SERVICE_IDS.map((id) => (
            <span key={id} className="flex items-center gap-1">
              {SERVICES[id].name} <StatusBadge status={snap.services[id].status} />
              {snap.chaos.find((c) => c.serviceId === id) && <Badge tone="down">{FAULTS[snap.chaos.find((c) => c.serviceId === id)!.fault as FaultId].label}</Badge>}
            </span>
          ))}
        </div>
      )}
      <div className="grid gap-3 md:grid-cols-3">
        {SERVICE_IDS.map((sid) => (
          <Card key={sid}>
            <CardTitle>{SERVICES[sid].name}</CardTitle>
            <p className="mb-3 text-xs text-muted">{SERVICES[sid].description}</p>
            <ul className="space-y-2">
              {FAULT_IDS.filter((f) => FAULTS[f].services.includes(sid)).map((f) => {
                const active = snap?.chaos.some((c) => c.serviceId === sid);
                return (
                  <li key={f} className="flex items-start gap-2">
                    <Button size="sm" variant="secondary" className="shrink-0" disabled={busy !== null || active} onClick={() => inject(sid, f)} aria-label={`Inject ${FAULTS[f].label} on ${SERVICES[sid].name}`}>
                      <FlaskConical size={14} aria-hidden /> {FAULTS[f].label}
                    </Button>
                    <span className="text-xs text-muted">{FAULTS[f].description}</span>
                  </li>
                );
              })}
            </ul>
          </Card>
        ))}
      </div>
      <p className="text-xs text-muted">Limit: 10 injections per 10 minutes per sandbox. One active fault per service.</p>
    </div>
  );
}

export default function ChaosPage() {
  return (
    <WorldGate>
      <Lab />
    </WorldGate>
  );
}
