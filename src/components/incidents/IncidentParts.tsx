"use client";
import Link from "next/link";
import { Bot, Cpu, FileText, Search } from "lucide-react";
import { ACTIONS, FAULTS, type FaultId } from "@/sim/catalog";
import type { Incident, IncidentAction, IncidentEvent, SimilarIncident } from "@/agent/types";
import { Badge, Button, Card, CardTitle, EmptyState } from "@/components/ui";
import { fmtSeconds, cn } from "@/lib/format";

const fname = (f: string | null | undefined) => (f && f in FAULTS ? FAULTS[f as FaultId].label : f ?? "unknown");

const STEP_TONE: Record<IncidentEvent["step"], string> = {
  monitor: "text-muted",
  detect: "text-degraded",
  collect: "text-muted",
  analyze: "text-primary",
  decide: "text-accent",
  recover: "text-recovering",
  verify: "text-healthy",
  learn: "text-primary",
  human: "text-down",
};

export function Timeline({ events }: { events: IncidentEvent[] }) {
  return (
    <ol className="space-y-2" aria-label="Timeline">
      {events.map((e, i) => (
        <li key={e.id ?? i} className="flex gap-3 text-sm">
          <span className="num w-14 shrink-0 text-xs text-muted">{e.tick * 5}s</span>
          <span className={cn("w-16 shrink-0 text-xs font-semibold uppercase", STEP_TONE[e.step])}>{e.step}</span>
          <span>{e.message}</span>
        </li>
      ))}
    </ol>
  );
}

export function EvidenceList({ inc }: { inc: Incident }) {
  const ev = inc.diagnosis?.evidence ?? [];
  if (!ev.length) return <EmptyState>No evidence collected yet.</EmptyState>;
  return (
    <ul className="space-y-1 text-sm">
      {ev.map((e, i) => (
        <li key={i} className="flex gap-2">
          <Badge tone={e.kind === "rule" ? "degraded" : e.kind === "change" ? "accent" : "neutral"}>{e.kind}</Badge>
          <span className={e.kind === "log" ? "num text-xs" : ""}>{e.text}</span>
        </li>
      ))}
    </ul>
  );
}

/** Local diagnosis vs LLM second opinion, side by side (stacked on mobile). */
export function DiagnosisCompare({ inc, onExplain, explaining }: { inc: Incident; onExplain?: () => void; explaining?: boolean }) {
  const d = inc.diagnosis;
  const l = inc.llmDiagnosis;
  const note = inc.llmNote;
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <div className="rounded-lg border border-border p-3">
        <div className="mb-2 flex items-center gap-2">
          <Cpu size={16} aria-hidden className="text-primary" />
          <h3 className="font-semibold">Local engine</h3>
          <Badge>{d?.source === "trained" ? "trained model" : "placeholder model"}</Badge>
        </div>
        {d ? (
          <>
            <p className="text-lg font-semibold">
              {fname(d.fault)} <span className="num text-sm text-muted">{Math.round(d.confidence * 100)}%</span>
            </p>
            <p className="mt-1 text-sm text-muted">{d.summary}</p>
            <ul className="mt-2 space-y-1">
              {d.top3.map((t) => (
                <li key={t.fault} className="flex items-center gap-2 text-xs">
                  <span className="w-32">{fname(t.fault)}</span>
                  <span className="h-2 flex-1 rounded bg-border">
                    <span className="block h-2 rounded bg-primary" style={{ width: `${Math.round(t.p * 100)}%` }} />
                  </span>
                  <span className="num w-10 text-right">{Math.round(t.p * 100)}%</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-muted">Not diagnosed yet.</p>
        )}
      </div>
      <div className="rounded-lg border border-accent/40 p-3">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <Bot size={16} aria-hidden className="text-accent" />
          <h3 className="font-semibold">LLM second opinion</h3>
          {l && <Badge tone="accent">{l.agreed ? "Agrees" : "Disagrees"}</Badge>}
          {l && <Badge>{l.provider}</Badge>}
        </div>
        {l ? (
          <>
            <p className="text-lg font-semibold">
              {fname(l.fault)} <span className="num text-sm text-muted">{Math.round(l.confidence * 100)}%</span>
            </p>
            <p className="mt-1 text-sm">{l.explanation}</p>
            <p className="mt-2 text-xs text-muted">
              Suggests: {ACTIONS[l.suggested_action]?.label} (advisory only: the agent decides with its own playbook).
              {l.caveats ? ` Caveats: ${l.caveats}` : ""}
            </p>
          </>
        ) : note?.status === "budget" ? (
          <p className="rounded bg-accent/10 p-2 text-sm text-accent">{note.message ?? "AI explanation paused (free daily quota). Local analysis shown."}</p>
        ) : note?.status === "pending" ? (
          <p className="text-sm text-muted">Asking the LLM…</p>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-muted">{note?.message ?? "No LLM explanation for this incident."}</p>
            <Badge>Local analysis</Badge>
            {onExplain && (
              <div>
                <Button size="sm" variant="secondary" onClick={onExplain} disabled={explaining}>
                  {explaining ? "Asking…" : "Ask the LLM now"}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function VerificationProbes({ a }: { a: IncidentAction }) {
  if (!a.verification.length) return null;
  return (
    <ol className="mt-2 flex flex-wrap gap-1" aria-label="Verification probes">
      {a.verification.map((v) => (
        <li key={v.tick} title={v.checks.join(" · ")} className={cn("num rounded px-1.5 py-0.5 text-[11px]", v.healthy ? "bg-healthy/10 text-healthy" : "bg-down/10 text-down")}>
          {v.healthy ? "✓" : "✗"} {v.tick * 5}s
        </li>
      ))}
    </ol>
  );
}

export function ActionList({ actions }: { actions: IncidentAction[] }) {
  if (!actions.length) return <EmptyState>No actions yet.</EmptyState>;
  return (
    <ol className="space-y-3">
      {actions.map((a) => (
        <li key={a.id} className="rounded-lg border border-border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="num text-xs text-muted">#{a.attempt}</span>
            <span className="font-medium">{ACTIONS[a.action].label}</span>
            <Badge tone={a.risk === "high" ? "down" : a.risk === "medium" ? "degraded" : "neutral"}>{a.risk} risk</Badge>
            <Badge tone={a.status === "succeeded" ? "healthy" : a.status === "failed" ? "down" : a.status === "executing" ? "recovering" : a.status === "rejected" ? "neutral" : "accent"}>{a.status}</Badge>
            <Badge>{a.decidedBy}</Badge>
            <span className="num ml-auto text-xs text-muted">score {a.score.toFixed(2)}</span>
          </div>
          <p className="mt-1 text-xs text-muted">{a.reason}</p>
          <VerificationProbes a={a} />
        </li>
      ))}
    </ol>
  );
}

export function SimilarList({ items }: { items: SimilarIncident[] }) {
  if (!items.length) return <p className="text-sm text-muted">No similar resolved incidents yet. The agent gets better at this as history builds up.</p>;
  return (
    <ul className="space-y-1 text-sm">
      {items.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center gap-2">
          <Search size={14} aria-hidden className="text-muted" />
          <Link href={`/incidents/${s.id}`} className="text-primary underline">
            {fname(s.finalFault)}
          </Link>
          <span className="text-muted">fixed by {s.resolvedBy ? ACTIONS[s.resolvedBy].label : "?"}</span>
          <span className="num text-xs text-muted">MTTR {fmtSeconds(s.mttrSeconds)}</span>
        </li>
      ))}
    </ul>
  );
}

function md(text: string) {
  // tiny, safe markdown: headings + bullets + paragraphs, rendered as React nodes
  return text
    .replace(/^<!--llm-->\n?/, "")
    .split("\n")
    .map((line, i) => {
      if (/^#{1,3}\s/.test(line)) return <h3 key={i}>{line.replace(/^#{1,3}\s/, "")}</h3>;
      if (/^\*\*.+\*\*$/.test(line.trim())) return <h3 key={i}>{line.replace(/\*\*/g, "")}</h3>;
      if (/^[-*]\s/.test(line)) return <li key={i} className="ml-4 list-disc">{line.replace(/^[-*]\s/, "").replace(/\*\*/g, "")}</li>;
      if (!line.trim()) return null;
      return <p key={i}>{line.replace(/\*\*/g, "")}</p>;
    });
}

export function PostmortemCard({ text }: { text: string | null }) {
  return (
    <Card>
      <div className="mb-2 flex items-center gap-2">
        <FileText size={16} aria-hidden />
        <CardTitle>Postmortem</CardTitle>
        {text?.startsWith("<!--llm-->") ? <Badge tone="accent">written by LLM</Badge> : text ? <Badge>template</Badge> : null}
      </div>
      {text ? <div className="prose-pm space-y-1 text-sm">{md(text)}</div> : <p className="text-sm text-muted">Written automatically when the incident closes.</p>}
    </Card>
  );
}
