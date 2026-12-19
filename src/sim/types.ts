import type { ActionId, FaultId, MetricId, ServiceId } from "./catalog";

export type ServiceStatus = "healthy" | "degraded" | "down" | "recovering";

export type MetricPoint = { t: number } & Partial<Record<MetricId, number>>;

export type LogLine = {
  t: number;
  service: ServiceId;
  level: "info" | "warn" | "error";
  msg: string;
};

export type ServiceState = {
  status: ServiceStatus;
  modelVersion?: string;
  previousModelVersion?: string;
  provider?: "primary" | "backup";
  replicas: number;
  cache: { warm: boolean };
  /** Tick until which an action is blocked on this service. */
  cooldowns: Partial<Record<ActionId, number>>;
  /** Visible change log (deploys, failovers) — operators can see these. */
  changes: { t: number; what: string }[];
};

export type ActiveFault = {
  id: string;
  fault: FaultId;
  serviceId: ServiceId;
  startTick: number;
  rampTicks: number;
  severity: number;
  /** Accumulator for faults that grow over time (memory leak, staleness). */
  acc: number;
  /** A partial fix suppresses the fault until this tick, then it relapses. */
  suppressedUntil?: number;
  suppressKind?: "all" | "errors";
};

export type FaultLogEntry = {
  fault: FaultId;
  serviceId: ServiceId;
  startTick: number;
  endTick: number | null;
  endedBy?: ActionId | "chaos_clear" | "human";
};

export type PendingEffect = {
  id: string;
  serviceId: ServiceId;
  action: ActionId;
  startTick: number;
  landTick: number;
};

export type Modifiers = {
  throttleUntil: number;
  scaleUntil: number;
  coldCacheUntil: number;
};

export type Blip = { until: number; metric: MetricId; factor: number } | null;

export type BreakerState = { failures: number[]; openUntil: number };

/** Detector memory that lives with the world (not ground truth). */
export type DetectorMemory = {
  streak: Partial<Record<ServiceId, number>>;
  cpuHigh: Partial<Record<ServiceId, number>>;
};

export type ScheduledFault = { atTick: number; serviceId: ServiceId; fault: FaultId };

export type WorldState = {
  tick: number;
  seed: number;
  rng: { s: number };
  services: Record<ServiceId, ServiceState>;
  history: Record<ServiceId, MetricPoint[]>;
  logs: LogLine[];
  /** Ground truth. Agent and detector code must never read it. */
  truth: { activeFaults: ActiveFault[]; faultLog: FaultLogEntry[] };
  pendingEffects: PendingEffect[];
  breaker: Partial<Record<ActionId, BreakerState>>;
  /** AR(1) noise per service/metric. */
  ar: Record<ServiceId, Partial<Record<MetricId, number>>>;
  blips: Record<ServiceId, Blip>;
  mods: Record<ServiceId, Modifiers>;
  detector: DetectorMemory;
  scheduled: ScheduledFault[];
  noise: boolean;
  showcaseRandomFaults?: boolean;
  idCounter: number;
};
