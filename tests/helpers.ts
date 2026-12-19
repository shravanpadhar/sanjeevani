import { MemoryRepo } from "@/db/memory";
import { createWorldState, injectFault } from "@/sim/simulator";
import { stepWorld, observe } from "@/engine/core";
import { loadModels, placeholderBundle, type ModelBundle } from "@/ml/models";
import { DEFAULT_SETTINGS, type AgentSettings, type Incident, type Mode } from "@/agent/types";
import type { FaultId, ServiceId } from "@/sim/catalog";
import type { WorldState } from "@/sim/types";

export function makeRunner(opts: {
  seed?: number;
  mode?: Mode;
  settings?: Partial<AgentSettings>;
  models?: ModelBundle | "placeholder";
  noise?: boolean;
  repo?: MemoryRepo;
} = {}) {
  const repo = opts.repo ?? new MemoryRepo();
  const state: WorldState = createWorldState(opts.seed ?? 1, { noise: opts.noise ?? false, warmupTicks: 20 });
  const incidents: Incident[] = [];
  let n = 0;
  const models = opts.models === "placeholder" ? placeholderBundle() : opts.models ?? loadModels();
  const run = {
    repo,
    state,
    incidents,
    mode: opts.mode ?? ("autonomous" as Mode),
    settings: { ...DEFAULT_SETTINGS, ...opts.settings },
    async tick(k = 1) {
      for (let i = 0; i < k; i++) {
        await stepWorld(state, incidents, {
          worldId: "w1",
          mode: run.mode,
          settings: run.settings,
          store: repo,
          models,
          newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
        });
        await repo.saveIncidents(incidents);
      }
    },
    inject(service: ServiceId, fault: FaultId) {
      const r = injectFault(state, service, fault);
      if (!r.ok) throw new Error(r.reason);
    },
    obs: () => observe(state),
    incidentFor(service: ServiceId) {
      return incidents.filter((i) => i.serviceId === service).at(-1);
    },
  };
  return run;
}
