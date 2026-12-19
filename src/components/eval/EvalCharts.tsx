"use client";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { EvalResults } from "@/engine/eval-results";
import { faultName } from "@/components/dashboard/IncidentFeed";

export function AblationChart({ configs }: { configs: EvalResults["configs"] }) {
  const data = configs.map((c) => ({ name: c.name, F1: +c.detection.f1.toFixed(3), Recovery: +c.recoverySuccess.toFixed(3), "First action": +c.firstActionSuccess.toFixed(3) }));
  return (
    <div className="h-64" aria-hidden>
      <ResponsiveContainer>
        <BarChart data={data}>
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
          <XAxis dataKey="name" tick={{ fontSize: 11 }} />
          <YAxis domain={[0, 1]} tick={{ fontSize: 11 }} width={32} />
          <Tooltip />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="F1" fill="var(--primary)" isAnimationActive={false} />
          <Bar dataKey="Recovery" fill="var(--healthy)" isAnimationActive={false} />
          <Bar dataKey="First action" fill="var(--accent)" isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function LearningCurve({ data }: { data: EvalResults["learningCurve"] }) {
  return (
    <div className="h-64" aria-hidden>
      <ResponsiveContainer>
        <LineChart data={data}>
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
          <XAxis dataKey="index" tick={{ fontSize: 11 }} />
          <YAxis domain={[0, 1]} tick={{ fontSize: 11 }} width={32} />
          <Tooltip />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Line dataKey="on" name="learning on" stroke="var(--primary)" strokeWidth={2} dot={false} isAnimationActive={false} />
          <Line dataKey="off" name="learning off" stroke="var(--muted)" strokeWidth={2} dot={false} strokeDasharray="4 3" isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ConfusionMatrix({ title, classes, matrix }: { title: string; classes: string[]; matrix: number[][] }) {
  const max = Math.max(1, ...matrix.flat());
  return (
    <div className="overflow-x-auto">
      <table className="text-xs">
        <caption className="mb-1 text-left text-sm font-medium">{title}</caption>
        <thead>
          <tr>
            <th className="p-1 text-left font-normal text-muted">true ↓ / pred →</th>
            {classes.map((c) => (
              <th key={c} className="p-1 font-normal text-muted" scope="col">
                {faultName(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {matrix.map((row, i) => (
            <tr key={i}>
              <th scope="row" className="p-1 text-left font-normal">
                {faultName(classes[i])}
              </th>
              {row.map((v, j) => (
                <td key={j} className="num p-1 text-center" style={{ background: `color-mix(in srgb, var(--primary) ${Math.round((v / max) * 70)}%, transparent)`, color: v / max > 0.5 ? "white" : undefined }}>
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
