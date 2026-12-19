"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import type { AgentSettings, Mode } from "@/agent/types";
import type { IncidentSummary } from "@/engine/snapshot";
import { ACTIONS, SERVICES, type ActionId } from "@/sim/catalog";
import { api, useApi, type ApiError } from "@/hooks/useApi";
import { Button, Card, CardTitle, EmptyState, LoadingState, PageHeader } from "@/components/ui";
import { WorldGate } from "@/components/WorldGate";
import { faultName } from "@/components/dashboard/IncidentFeed";
import { useToast } from "@/components/toast";

const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: "autonomous", label: "Autonomous", hint: "Acts alone when confident; asks for high-risk or low-confidence fixes." },
  { id: "supervised", label: "Supervised", hint: "Proposes every action; you approve or reject." },
  { id: "observe", label: "Observe-only", hint: "Detects and diagnoses, never acts." },
];

const SLIDERS: { key: keyof AgentSettings; label: string; min: number; max: number; step: number; fmt?: (v: number) => string }[] = [
  { key: "minConfidence", label: "Min confidence to act alone", min: 0.5, max: 0.95, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
  { key: "maxAttempts", label: "Max attempts per incident", min: 1, max: 5, step: 1 },
  { key: "verifyTicks", label: "Healthy ticks to verify", min: 2, max: 5, step: 1 },
  { key: "verifyTimeout", label: "Verification timeout (ticks)", min: 6, max: 20, step: 1 },
  { key: "cooldownTicks", label: "Cooldown, same action + service (ticks)", min: 3, max: 20, step: 1 },
  { key: "maxConcurrent", label: "Max concurrent recoveries", min: 1, max: 3, step: 1 },
];

export function ApprovalCard({ i, onDone }: { i: IncidentSummary; onDone: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function act(kind: "approve" | "reject") {
    setBusy(true);
    try {
      await api(`/api/incidents/${i.id}/${kind}`, { method: "POST" });
      toast(kind === "approve" ? "Approved: the agent is executing the fix." : "Rejected: the agent will propose another action.", "success");
      onDone();
    } catch (e) {
      toast((e as ApiError).message, "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <li className="rounded-lg border border-accent/50 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/incidents/${i.id}`} className="font-medium underline">
          {SERVICES[i.serviceId].name}: {faultName(i.fault)}
        </Link>
        {i.confidence !== null && <span className="num text-xs text-muted">{Math.round(i.confidence * 100)}% confidence</span>}
      </div>
      <p className="mt-1 text-sm">
        Proposed: <strong>{i.proposed ? ACTIONS[i.proposed as ActionId].label : "–"}</strong>
      </p>
      <div className="mt-2 flex gap-2">
        <Button size="sm" onClick={() => act("approve")} disabled={busy}>
          Approve
        </Button>
        <Button size="sm" variant="secondary" onClick={() => act("reject")} disabled={busy}>
          Reject
        </Button>
      </div>
    </li>
  );
}

function AgentView() {
  const toast = useToast();
  const cfg = useApi<{ mode: Mode; settings: AgentSettings }>("/api/agent/settings");
  const q = useApi<{ items: IncidentSummary[] }>("/api/incidents?status=awaiting_approval");
  const [mode, setMode] = useState<Mode>("autonomous");
  const [settings, setSettings] = useState<AgentSettings | null>(null);
  useEffect(() => {
    if (cfg.data) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMode(cfg.data.mode);
      setSettings(cfg.data.settings);
    }
  }, [cfg.data]);
  useEffect(() => {
    const t = setInterval(q.reload, 5000);
    return () => clearInterval(t);
  }, [q.reload]);

  async function save() {
    try {
      await api("/api/agent/settings", { method: "PUT", body: JSON.stringify({ mode, settings }) });
      toast("Saved.", "success");
    } catch (e) {
      toast((e as ApiError).message, "error");
    }
  }
  if (!settings) return <LoadingState />;
  return (
    <div className="space-y-4">
      <PageHeader title="Agent" subtitle="Human in the loop: choose how much the agent may do on its own." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle className="mb-3">Mode</CardTitle>
          <fieldset className="space-y-2">
            <legend className="sr-only">Autonomy mode</legend>
            {MODES.map((m) => (
              <label key={m.id} className="flex cursor-pointer items-start gap-3 rounded-md border border-border p-3 has-[:checked]:border-primary">
                <input type="radio" name="mode" value={m.id} checked={mode === m.id} onChange={() => setMode(m.id)} className="mt-1" />
                <span>
                  <span className="font-medium">{m.label}</span>
                  <span className="block text-xs text-muted">{m.hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <CardTitle className="mb-3 mt-5">Guardrails</CardTitle>
          <div className="space-y-4">
            {SLIDERS.map((s) => {
              const v = settings[s.key] as number;
              const id = `g-${s.key}`;
              return (
                <div key={s.key}>
                  <label htmlFor={id} className="flex justify-between text-sm">
                    <span>{s.label}</span>
                    <span className="num">{s.fmt ? s.fmt(v) : v}</span>
                  </label>
                  <input id={id} type="range" min={s.min} max={s.max} step={s.step} value={v} className="w-full accent-[var(--primary)]" onChange={(e) => setSettings({ ...settings, [s.key]: Number(e.target.value) })} />
                </div>
              );
            })}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={settings.learning} onChange={(e) => setSettings({ ...settings, learning: e.target.checked })} /> Use learned success rates
            </label>
            <p className="text-xs text-muted">High-risk actions (retrain) always need approval in supervised mode, and in autonomous mode when confidence is below 80%. Circuit breaker: 3 failures of an action within 50 ticks disable it for 50 ticks.</p>
          </div>
          <Button className="mt-4" onClick={save}>
            Save
          </Button>
        </Card>
        <Card>
          <CardTitle className="mb-3">Approvals queue</CardTitle>
          {q.data?.items.length ? (
            <ul className="space-y-2">
              {q.data.items.map((i) => (
                <ApprovalCard key={i.id} i={i} onDone={q.reload} />
              ))}
            </ul>
          ) : (
            <EmptyState>Nothing waiting. Switch to Supervised mode to approve each fix yourself.</EmptyState>
          )}
        </Card>
      </div>
    </div>
  );
}

export default function AgentPage() {
  return (
    <WorldGate>
      <AgentView />
    </WorldGate>
  );
}
