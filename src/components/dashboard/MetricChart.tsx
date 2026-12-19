"use client";
import { CartesianGrid, Line, LineChart, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { MetricPoint } from "@/sim/types";
import { SERVICES, type MetricId, type ServiceId } from "@/sim/catalog";
import { fmtMetric } from "@/lib/format";

export function MetricChart({ service, metric, history, color = "var(--primary)" }: { service: ServiceId; metric: MetricId; history: MetricPoint[]; color?: string }) {
  const spec = SERVICES[service].spec[metric];
  const data = history.map((p) => ({ t: p.t * 5, v: p[metric] ?? null }));
  const last = data.at(-1)?.v;
  const max = Math.max(...data.map((d) => d.v ?? 0));
  const summary = `${spec?.label ?? metric} for ${SERVICES[service].name}: latest ${fmtMetric(metric, last ?? undefined)}, max ${fmtMetric(metric, max)} over the last ${data.length * 5} s. Normal range ${spec?.lo}–${spec?.hi}.`;
  return (
    <figure>
      <figcaption className="mb-1 text-xs font-medium text-muted">
        {spec?.label ?? metric} <span className="num">({fmtMetric(metric, last ?? undefined)})</span>
      </figcaption>
      <div className="h-56 w-full" aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
            {spec && <ReferenceArea y1={spec.lo} y2={spec.hi} fill="var(--healthy)" fillOpacity={0.06} />}
            <XAxis dataKey="t" tickFormatter={(x) => `${x}s`} tick={{ fontSize: 11, fill: "var(--muted)" }} minTickGap={30} />
            <YAxis tick={{ fontSize: 11, fill: "var(--muted)" }} width={48} tickFormatter={(v) => fmtMetric(metric, v)} />
            <Tooltip formatter={(v) => fmtMetric(metric, Number(v))} labelFormatter={(l) => `t=${l}s`} />
            <Line type="monotone" dataKey="v" stroke={color} strokeWidth={2} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="sr-only">{summary}</p>
    </figure>
  );
}
