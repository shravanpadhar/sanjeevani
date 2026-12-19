/**
 * Seeded PRNG (mulberry32). The state is a single uint32 so it can be stored
 * inside the world's JSON state and resumed exactly.
 */
export type RngState = { s: number };

export function createRng(seed: number): RngState {
  return { s: seed >>> 0 };
}

/** Uniform in [0, 1). Mutates the state. */
export function next(r: RngState): number {
  r.s = (r.s + 0x6d2b79f5) >>> 0;
  let t = r.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function uniform(r: RngState, lo: number, hi: number): number {
  return lo + (hi - lo) * next(r);
}

export function int(r: RngState, lo: number, hiInclusive: number): number {
  return lo + Math.floor(next(r) * (hiInclusive - lo + 1));
}

export function chance(r: RngState, p: number): boolean {
  return next(r) < p;
}

export function pick<T>(r: RngState, items: readonly T[]): T {
  return items[Math.floor(next(r) * items.length)];
}

/** Approximately normal(0, 1) via the sum of 4 uniforms (cheap and bounded). */
export function gauss(r: RngState): number {
  return (next(r) + next(r) + next(r) + next(r) - 2) * Math.sqrt(3);
}

export function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 31);
}
