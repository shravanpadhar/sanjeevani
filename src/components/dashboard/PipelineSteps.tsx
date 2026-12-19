import type { PipelineStep } from "@/engine/snapshot";
import { cn } from "@/lib/format";

export const STEPS: { id: PipelineStep; label: string; hint: string }[] = [
  { id: "monitor", label: "Monitor", hint: "metrics every 5 s" },
  { id: "detect", label: "Detect", hint: "11 rules + Isolation Forest" },
  { id: "collect", label: "Collect", hint: "evidence + similar incidents" },
  { id: "analyze", label: "Diagnose", hint: "classifier + rule votes" },
  { id: "decide", label: "Decide", hint: "playbook × learning × guardrails" },
  { id: "recover", label: "Recover", hint: "1 of 9 safe actions" },
  { id: "verify", label: "Verify", hint: "3 healthy ticks" },
  { id: "learn", label: "Learn", hint: "update success rates" },
];

export function PipelineSteps({ active, current }: { active: PipelineStep[]; current: PipelineStep }) {
  const on = new Set(active);
  return (
    <ol aria-label="Agent pipeline" className="flex flex-col gap-2 md:grid md:grid-cols-8 md:gap-1">
      {STEPS.map((s, i) => {
        const isOn = on.has(s.id);
        const isCur = s.id === current && current !== "monitor";
        return (
          <li
            key={s.id}
            aria-current={isCur ? "step" : undefined}
            className={cn(
              "flex items-center gap-3 rounded-md border px-3 py-2 md:flex-col md:items-start md:gap-0.5",
              isCur ? "pulse border-accent bg-accent/5" : isOn ? "border-primary/50 bg-primary/5" : "border-border bg-surface",
            )}
          >
            <span className={cn("num text-xs", isOn ? "text-primary" : "text-muted")}>{i + 1}</span>
            <span className={cn("text-sm font-medium", isCur ? "text-accent" : isOn ? "text-text" : "text-muted")}>{s.label}</span>
            <span className="text-[11px] text-muted md:block">{s.hint}</span>
          </li>
        );
      })}
    </ol>
  );
}
