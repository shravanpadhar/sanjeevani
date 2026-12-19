import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { AlertTriangle, CheckCircle2, CircleSlash, Loader2, RefreshCw, XCircle } from "lucide-react";
import { cn } from "@/lib/format";

type BtnProps = ComponentProps<"button"> & { variant?: "primary" | "secondary" | "ghost" | "danger"; size?: "sm" | "md" };

const btnBase = "inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none min-h-10";
const btnVariants = {
  primary: "bg-primary text-white hover:bg-primary-hover",
  secondary: "border border-border bg-surface text-text hover:bg-bg",
  ghost: "text-primary hover:bg-bg",
  danger: "bg-down text-white hover:opacity-90",
};
const btnSizes = { sm: "px-3 text-sm min-h-9", md: "px-4 text-sm" };

export function Button({ variant = "primary", size = "md", className, ...p }: BtnProps) {
  return <button className={cn(btnBase, btnVariants[variant], btnSizes[size], className)} {...p} />;
}

export function LinkButton({ href, variant = "primary", className, children }: { href: string; variant?: keyof typeof btnVariants; className?: string; children: ReactNode }) {
  return (
    <Link href={href} className={cn(btnBase, btnVariants[variant], btnSizes.md, className)}>
      {children}
    </Link>
  );
}

export function Card({ className, ...p }: ComponentProps<"section">) {
  return <section className={cn("rounded-lg border border-border bg-surface p-4", className)} {...p} />;
}

export function CardTitle({ children, className }: { children: ReactNode; className?: string }) {
  return <h2 className={cn("text-sm font-semibold text-text", className)}>{children}</h2>;
}

export function Badge({ children, tone = "neutral", className }: { children: ReactNode; tone?: "neutral" | "healthy" | "degraded" | "down" | "recovering" | "accent" | "primary"; className?: string }) {
  const tones = {
    neutral: "border-border text-muted",
    healthy: "border-healthy text-healthy",
    degraded: "border-degraded text-degraded",
    down: "border-down text-down",
    recovering: "border-recovering text-recovering",
    accent: "border-accent text-accent",
    primary: "border-primary text-primary",
  };
  return <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium", tones[tone], className)}>{children}</span>;
}

const STATUS = {
  healthy: { tone: "healthy", icon: CheckCircle2, label: "Healthy" },
  degraded: { tone: "degraded", icon: AlertTriangle, label: "Degraded" },
  down: { tone: "down", icon: XCircle, label: "Down" },
  recovering: { tone: "recovering", icon: RefreshCw, label: "Recovering" },
} as const;

/** Status is always color + icon + text. */
export function StatusBadge({ status }: { status: keyof typeof STATUS }) {
  const s = STATUS[status];
  const Icon = s.icon;
  return (
    <Badge tone={s.tone}>
      <Icon size={13} aria-hidden /> {s.label}
    </Badge>
  );
}

const INC = {
  detected: { tone: "degraded", label: "Detected" },
  diagnosing: { tone: "degraded", label: "Diagnosing" },
  awaiting_approval: { tone: "accent", label: "Awaiting approval" },
  recovering: { tone: "recovering", label: "Recovering" },
  verifying: { tone: "recovering", label: "Verifying" },
  resolved: { tone: "healthy", label: "Resolved" },
  escalated: { tone: "down", label: "Escalated" },
  rejected: { tone: "neutral", label: "Rejected" },
} as const;

export function IncidentStatusBadge({ status }: { status: keyof typeof INC }) {
  const s = INC[status];
  const Icon = status === "resolved" ? CheckCircle2 : status === "escalated" ? XCircle : status === "rejected" ? CircleSlash : status === "recovering" || status === "verifying" ? RefreshCw : AlertTriangle;
  return (
    <Badge tone={s.tone}>
      <Icon size={13} aria-hidden /> {s.label}
    </Badge>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-border/60", className)} aria-hidden />;
}

export function LoadingState({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 py-8 text-muted" role="status">
      <Loader2 className="animate-spin" size={16} aria-hidden /> {label}
    </div>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-border p-6 text-center text-muted">{children}</div>;
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-down/40 bg-down/5 p-4 text-down">
      <XCircle size={16} aria-hidden />
      <span>{message}</span>
      {onRetry && (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

export function MetricTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <div className="text-xs text-muted">{label}</div>
      <div className="num mt-1 text-2xl font-semibold text-text">{value}</div>
      {hint && <div className="mt-1 text-xs text-muted">{hint}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold">{title}</h1>
        {subtitle && <p className="mt-1 text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
