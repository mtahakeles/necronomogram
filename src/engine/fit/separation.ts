import { expit } from "./numeric.js";

/**
 * Separation diagnostic for a fitted logistic model (Requirement 5.4).
 *
 * Rules (statistics.md §2):
 *  1. Standardize each predictor column (j >= 1, intercept excluded) to unit
 *     variance: the standardized coefficient is b_j * sd_j (dividing x by its
 *     standard deviation multiplies the coefficient by it). Columns with
 *     sd < 1e-12 are constant and skipped — rank deficiency catches those.
 *  2. Flag when any |b_j_standardized| > 50.
 *  3. Flag when more than 5 % of rows have fitted mu < 1e-10 or mu > 1 - 1e-10.
 *
 * Returns { flag: true, message } when separation is detected,
 * otherwise { flag: false }.
 */
export function checkSeparation(
  beta: Float64Array,
  X: Float64Array[],
): { flag: boolean; message?: string } {
  const n = X.length;
  const p = beta.length;
  if (n === 0) return { flag: false };

  // (a) standardized coefficient magnitude
  for (let j = 1; j < p; j++) {
    let mean = 0;
    for (let i = 0; i < n; i++) mean += X[i]![j]!;
    mean /= n;
    let variance = 0;
    for (let i = 0; i < n; i++) {
      const d = X[i]![j]! - mean;
      variance += d * d;
    }
    variance /= Math.max(n - 1, 1);
    const sd = Math.sqrt(variance);
    if (sd < 1e-12) continue; // zero-variance column: unstandardizable, skip
    if (Math.abs(beta[j]! * sd) > 50) {
      return {
        flag: true,
        message: "complete or quasi-complete separation: estimates are unreliable",
      };
    }
  }

  // (b) fitted probabilities pinned at 0/1
  let pinned = 0;
  for (let i = 0; i < n; i++) {
    let lp = 0;
    const xi = X[i]!;
    for (let j = 0; j < p; j++) lp += xi[j]! * beta[j]!;
    const mu = expit(lp);
    if (mu < 1e-10 || mu > 1 - 1e-10) pinned++;
  }
  if (pinned / n > 0.05) {
    return {
      flag: true,
      message: "complete or quasi-complete separation: estimates are unreliable",
    };
  }

  return { flag: false };
}
