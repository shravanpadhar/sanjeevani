import type { ActionId, FaultId, Risk, ServiceId } from "@/sim/catalog";
import type { LogLine, MetricPoint, ServiceStatus } from "@/sim/types";

/** What the agent can see. Never contains ground truth. */
export type ServiceObservation = {
  status: ServiceStatus;
  modelVersion?: string;
  provider?: "primary" | "backup";
  replicas: number;
  changes: { t: number; what: string }[];
  history: MetricPoint[];
  inFlight: boolean;
};

export type Observation = {
  tick: number;
  services: Record<ServiceId, ServiceObservation>;
  logs: LogLine[];
};

export type RuleHit = { id: string; label: string; detail: string; faults: FaultId[] };

export type ServiceDetection = {
  serviceId: ServiceId;
  rules: RuleHit[];
  anomaly: number;
  threshold: number;
  raw: boolean;
  streak: number;
  signal: boolean;
  features: Record<string, number>;
};

export type IncidentStatus =
  | "detected"
  | "diagnosing"
  | "awaiting_approval"
  | "recovering"
  | "verifying"
  | "resolved"
  | "escalated"
  | "rejected";

export const OPEN_STATUSES: IncidentStatus[] = [
  "detected",
  "diagnosing",
  "awaiting_approval",
  "recovering",
  "verifying",
];

export type Evidence = { kind: "rule" | "feature" | "log" | "change"; text: string };

export type Diagnosis = {
  fault: FaultId;
  confidence: number;
  probs: Partial<Record<FaultId, number>>;
  top3: { fault: FaultId; p: number }[];
  evidence: Evidence[];
  summary: string;
  source: "trained" | "placeholder";
};

export type LlmDiagnosis = {
  fault: FaultId | "unknown";
  confidence: number;
  explanation: string;
  evidence_used: string[];
  suggested_action: ActionId;
  caveats?: string;
  provider: string;
  model: string;
  agreed: boolean;
  cached?: boolean;
};

export type LlmNote = { status: "pending" | "done" | "budget" | "offline" | "error"; message?: string };

export type ActionStatus = "proposed" | "approved" | "rejected" | "executing" | "succeeded" | "failed";

export type VerificationProbe = { tick: number; healthy: boolean; checks: string[] };

export type IncidentAction = {
  id: string;
  attempt: number;
  action: ActionId;
  risk: Risk;
  status: ActionStatus;
  decidedBy: "agent" | "human";
  reason: string;
  score: number;
  startedTick: number | null;
  endedTick: number | null;
  verification: VerificationProbe[];
};

export type IncidentEvent = {
  id?: number;
  tick: number;
  step: "monitor" | "detect" | "collect" | "analyze" | "decide" | "recover" | "verify" | "learn" | "human";
  message: string;
  data?: unknown;
};

export type SimilarIncident = {
  id: string;
  serviceId: ServiceId;
  finalFault: string | null;
  resolvedBy: ActionId | null;
  detectedTick: number;
  mttrSeconds: number | null;
};

export type Incident = {
  id: string;
  worldId: string;
  serviceId: ServiceId;
  status: IncidentStatus;
  detectedTick: number;
  resolvedTick: number | null;
  detection: {
    rules: RuleHit[];
    anomaly: number;
    threshold: number;
    firstRawTick: number;
  };
  diagnosis: Diagnosis | null;
  llmDiagnosis: LlmDiagnosis | null;
  llmNote: LlmNote | null;
  finalFault: string | null;
  confidence: number | null;
  similarIds: string[];
  similar: SimilarIncident[];
  postmortem: string | null;
  groundTruth: string | null;
  createdAt?: string;
  /** Agent bookkeeping. */
  attempts: number;
  watchUntil: number | null;
  verifyStart: number | null;
  healthyStreak: number;
  waitingNote?: string | null;
  actions: IncidentAction[];
  events: IncidentEvent[];
  /** In-memory flags for persistence. */
  dirty?: boolean;
  isNew?: boolean;
};

export type Mode = "autonomous" | "supervised" | "observe";

export type AgentSettings = {
  minConfidence: number;
  maxAttempts: number;
  verifyTicks: number;
  verifyTimeout: number;
  cooldownTicks: number;
  maxConcurrent: number;
  learning: boolean;
  useRetrieval: boolean;
};

export const DEFAULT_SETTINGS: AgentSettings = {
  minConfidence: 0.6,
  maxAttempts: 3,
  verifyTicks: 3,
  verifyTimeout: 10,
  cooldownTicks: 6,
  maxConcurrent: 2,
  learning: true,
  useRetrieval: true,
};

export type ActionStat = { faultType: string; action: ActionId; successes: number; failures: number };
