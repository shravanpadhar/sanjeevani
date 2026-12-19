/**
 * Simulator → ml/data/telemetry.csv.gz
 * 400 episodes × 120 ticks × 3 services. One random fault per episode
 * (start tick 20–60) on one service; 15% of episodes are fault-free.
 * Columns: episode, tick, service, fault, is_anomalous, f_*
 *
 * Usage: npm run dataset [-- --episodes 400 --seed 2026]
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { FAULTS, FAULT_IDS, SERVICE_IDS } from "../src/sim/catalog";
import { createWorldState, injectFault, step } from "../src/sim/simulator";
import { createRng, chance, int, pick } from "../src/sim/rng";
import { activeFaultOn, isAnomalousAt } from "../src/sim/truth";
import { allFeatureNames, computeFeatures } from "../src/ml/features";

function arg(name: string, def: number): number {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : def;
}

const EPISODES = arg("episodes", 400);
const TICKS = arg("ticks", 120);
const SEED = arg("seed", 2026);

const feats = allFeatureNames();
const header = ["episode", "tick", "service", "fault", "is_anomalous", ...feats].join(",");
const lines: string[] = [header];
const r = createRng(SEED);
const combos = FAULT_IDS.flatMap((f) => FAULTS[f].services.map((s) => ({ f, s })));
let anomalous = 0;

for (let ep = 0; ep < EPISODES; ep++) {
  const state = createWorldState(SEED * 1000 + ep, { noise: true, warmupTicks: 12 });
  const faultFree = chance(r, 0.15);
  const plan = faultFree ? null : { ...pick(r, combos), at: int(r, 20, 60) };
  for (let t = 1; t <= TICKS; t++) {
    if (plan && t === plan.at) injectFault(state, plan.s, plan.f);
    step(state);
    for (const s of SERVICE_IDS) {
      const af = activeFaultOn(state, s);
      const anom = isAnomalousAt(state, s, state.tick);
      if (anom) anomalous++;
      const f = computeFeatures(s, state.history[s]);
      const row = [ep, t, s, anom && af ? af.fault : "none", anom ? 1 : 0, ...feats.map((n) => (n in f ? f[n] : ""))];
      lines.push(row.join(","));
    }
  }
}

const out = path.join(process.cwd(), "ml", "data", "telemetry.csv.gz");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, zlib.gzipSync(lines.join("\n") + "\n"));
console.log(`Wrote ${lines.length - 1} rows (${anomalous} anomalous) to ${path.relative(process.cwd(), out)}`);
