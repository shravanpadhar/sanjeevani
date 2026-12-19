import Link from "next/link";
import type { Snapshot } from "@/engine/snapshot";
import { SERVICES, type MetricId } from "@/sim/catalog";
import { fmtMetric, cn } from "@/lib/format";
import { StatusBadge } from "@/components/ui";

type Svc = Snapshot["services"][keyof Snapshot["services"]];

const SHOW: Record<string, MetricId[]> = {
  "inference-api": ["latency_p95_ms", "error_rate", "mem_pct", "drift_psi", "accuracy_proxy"],
  "llm-gateway": ["latency_p95_ms", "error_rate", "rate_limited_pct", "cost_per_min", "cache_hit_rate"],
  "feature-pipeline": ["latency_p95_ms", "error_rate", "freshness_min", "job_fail_rate", "queue_depth"],
};

export function ServiceCard({ svc, selected, onSelect }: { svc: Svc; selected?: boolean; onSelect?: () => void }) {
  const metrics = SHOW[svc.id] ?? [];
  return (
    <article
      className={cn("rounded-lg border bg-surface p-4 transition-colors", selected ? "border-primary" : "border-border")}
      aria-label={`${svc.name}: ${svc.status}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">
            <button onClick={onSelect} className="text-left hover:text-primary">
              {svc.name}
            </button>
          </h3>
          <p className="text-xs text-muted">
            {svc.description}
            {svc.modelVersion ? ` · ${svc.modelVersion}` : ""}
            {svc.provider ? ` · provider ${svc.provider}` : ""} · {svc.replicas} replicas
          </p>
        </div>
        <StatusBadge status={svc.status} />
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-3">
        {metrics.map((m) => {
          const spec = SERVICES[svc.id].spec[m];
          const v = svc.latest?.[m];
          const bad = v !== undefined && spec && (v < spec.lo || v > spec.hi);
          return (
            <div key={m}>
              <dt className="text-[11px] text-muted">{spec?.label ?? m}</dt>
              <dd className={cn("num text-sm", bad ? "font-semibold text-down" : "text-text")}>{fmtMetric(m, v)}</dd>
            </div>
          );
        })}
      </dl>
      {svc.openIncident && (
        <Link href={`/incidents/${svc.openIncident}`} className="mt-3 inline-block text-xs font-medium text-accent underline">
          Open incident →
        </Link>
      )}
    </article>
  );
}
