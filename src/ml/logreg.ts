/** Multinomial logistic regression (sklearn LogisticRegression + StandardScaler). */

export type LogRegModel = {
  features: string[];
  classes: string[];
  mean: number[];
  scale: number[];
  coef: number[][];
  intercept: number[];
};

export function predictProba(model: LogRegModel, x: number[]): number[] {
  const z = x.map((v, i) => (v - model.mean[i]) / (model.scale[i] || 1));
  const k = model.classes.length;
  if (k === 2 && model.coef.length === 1) {
    // sklearn binary case: one row of coefficients, sigmoid.
    let s = model.intercept[0];
    for (let i = 0; i < z.length; i++) s += model.coef[0][i] * z[i];
    const p1 = 1 / (1 + Math.exp(-s));
    return [1 - p1, p1];
  }
  const logits = model.coef.map((row, c) => {
    let s = model.intercept[c];
    for (let i = 0; i < z.length; i++) s += row[i] * z[i];
    return s;
  });
  const max = Math.max(...logits);
  const exps = logits.map((l) => Math.exp(l - max));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => e / sum);
}
