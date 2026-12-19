"use client";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Download } from "lucide-react";
import { useApi } from "@/hooks/useApi";
import type { Report } from "@/engine/reports";
import { Card, CardTitle, EmptyState, ErrorState, LoadingState, MetricTile, PageHeader } from "@/components/ui";
import { WorldGate, useOnTick } from "@/components/WorldGate";
import { fmtPct, fmtSeconds } from "@/lib/format";

function ReportView() {
  const { data, error, loading, reload } = useApi<Report>("/api/reports?scope=world");
  useOnTick(reload);
  if (loading && !data) return <LoadingState />;
  if (error || !data) return <ErrorState message={error?.message ?? "Failed"} onRetry={reload} />;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Reports"
        subtitle="Numbers for your sandbox."
        actions={
          <a href="/api/reports/export" className="inline-flex min-h-10 items-center gap-2 rounded-md border border-border bg-surface px-4 text-sm font-medium hover:bg-bg">
            <Download size={16} aria-hidden /> Export CSV
          </a>
        }
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricTile label="Incidents" value={String(data.incidents)} hint={`${data.open} open`} />
        <MetricTile label="Recovery success" value={fmtPct(data.successRate)} hint={`${data.resolved} resolved · ${data.escalated} escalated`} />
        <MetricTile label="MTTD" value={fmtSeconds(data.mttdSeconds)} />
        <MetricTile label="MTTR" value={fmtSeconds(data.mttrSeconds)} />
      </div>
      {data.incidents === 0 ? (
        <EmptyState>No incidents yet. Break something in the Chaos Lab first.</EmptyState>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardTitle className="mb-2">MTTR trend (s)</CardTitle>
            <div className="h-56" aria-hidden>
              <ResponsiveContainer>
                <LineChart data={data.mttrTrend.map((d, i) => ({ i: i + 1, mttr: d.mttr }))}>
                  <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                  <XAxis dataKey="i" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} width={36} />
                  <Tooltip />
                  <Line dataKey="mttr" stroke="var(--primary)" strokeWidth={2} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <p className="sr-only">MTTR for the last {data.mttrTrend.length} resolved incidents.</p>
          </Card>
          <Card>
            <CardTitle className="mb-2">Success by action</CardTitle>
            <div className="h-56" aria-hidden>
              <ResponsiveContainer>
                <BarChart data={data.byAction}>
                  <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                  <XAxis dataKey="action" tick={{ fontSize: 10 }} interval={0} angle={-20} textAnchor="end" height={50} />
                  <YAxis tick={{ fontSize: 11 }} width={30} allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="succeeded" stackId="a" fill="var(--healthy)" isAnimationActive={false} />
                  <Bar dataKey="failed" stackId="a" fill="var(--down)" isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <table className="sr-only">
              <tbody>
                {data.byAction.map((a) => (
                  <tr key={a.action}>
                    <td>{a.action}</td>
                    <td>{a.succeeded} succeeded</td>
                    <td>{a.failed} failed</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}
    </div>
  );
}

export default function ReportsPage() {
  return (
    <WorldGate>
      <ReportView />
    </WorldGate>
  );
}
