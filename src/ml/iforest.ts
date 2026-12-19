/**
 * Isolation Forest scorer with numerical parity to scikit-learn.
 * - inputs are cast to float32 before comparing (Math.fround)
 * - path length = edges root→leaf + c(n_leaf)
 * - score_samples = -2^(-mean_path / c(max_samples))
 */

export type IForestTree = {
  feature: number[];
  threshold: number[];
  left: number[];
  right: number[];
  n: number[];
};

export type IForestModel = {
  features: string[];
  max_samples: number;
  offset: number;
  threshold: number;
  trees: IForestTree[];
};

const EULER = 0.5772156649015329; // np.euler_gamma

export function averagePathLength(n: number): number {
  if (n <= 1) return 0;
  if (n === 2) return 1;
  return 2 * (Math.log(n - 1) + EULER) - (2 * (n - 1)) / n;
}

function pathLength(tree: IForestTree, x: number[]): number {
  let node = 0;
  let depth = 0;
  while (tree.left[node] !== -1) {
    const f = tree.feature[node];
    node = Math.fround(x[f]) <= tree.threshold[node] ? tree.left[node] : tree.right[node];
    depth += 1;
  }
  return depth + averagePathLength(tree.n[node]);
}

/** sklearn's score_samples (higher = more normal). */
export function scoreSamples(model: IForestModel, x: number[]): number {
  let total = 0;
  for (const t of model.trees) total += pathLength(t, x);
  const mean = total / model.trees.length;
  return -Math.pow(2, -mean / averagePathLength(model.max_samples));
}

/** Our anomaly score: higher = more anomalous. */
export function anomalyScore(model: IForestModel, x: number[]): number {
  return -scoreSamples(model, x);
}
