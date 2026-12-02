// Shared fast-check arbitraries for the model-engine spec.
// These generators are imported by the property test files in tests/properties/.
// datasetArb is itself full-rank-checked (design: "X full-rank checked in
// generation"), so no test can silently regress to a rank-deficient draw.
import * as fc from "fast-check";
import { cholesky } from "../../src/engine/fit/cholesky.js";

/** Finite double in [lo, hi] (no NaN, no infinities). */
export const finiteDouble = (lo: number, hi: number) =>
  fc.double({ min: lo, max: hi, noNaN: true, noDefaultInfinity: true });

/** A coefficient value in [-5, 5], excluding |b| < 1e-6. */
export const coeffArb = finiteDouble(-5, 5).filter((b) => Math.abs(b) >= 1e-6);

/** Number of predictors k in [1, 6]. */
export const kArb = fc.integer({ min: 1, max: 6 });

/** A predictor range [min, max] with min < max and width >= 1e-3. */
export const predictorRangeArb = fc
  .tuple(finiteDouble(-1e4, 1e4), finiteDouble(-1e4, 1e4))
  .filter(([a, b]) => Math.abs(b - a) >= 1e-3)
  .map(([a, b]) => [Math.min(a, b), Math.max(a, b)] as [number, number]);

/**
 * The unfiltered dataset generator: n in [50, 400], k in [1, 6], X with n rows
 * of k values, y of length n. Rank-deficient draws are possible.
 */
const rawDatasetArb = fc
  .tuple(fc.integer({ min: 50, max: 400 }), kArb)
  .chain(([n, k]) =>
    fc
      .tuple(
        fc.array(fc.array(finiteDouble(-10, 10), { minLength: k, maxLength: k }), {
          minLength: n,
          maxLength: n,
        }),
        fc.array(finiteDouble(-10, 10), { minLength: n, maxLength: n }),
      )
      .map(([X, y]) => ({ n, k, X, y })),
  );

/**
 * A synthetic dataset for fitting: n in [50, 400], k in [1, 6], X with n rows
 * of k values, y of length n. The intercept-augmented matrix [1 | X] is
 * checked for numerical full rank during generation (see isFullRankX), so
 * every draw is fittable by OLS/IRLS.
 */
export const datasetArb = rawDatasetArb.filter(({ X }) => isFullRankX(X));

/** A valid 2×2 contingency table (all cells in [1, 100]) for the logistic closed-form property. */
export const table2x2Arb = fc.record({
  n00: fc.integer({ min: 1, max: 100 }),
  n01: fc.integer({ min: 1, max: 100 }),
  n10: fc.integer({ min: 1, max: 100 }),
  n11: fc.integer({ min: 1, max: 100 }),
});

/** z values in [-30, 30] for the expit/logit round-trip property. */
export const zArb = finiteDouble(-30, 30);

/**
 * True when the intercept-augmented matrix [1 | X] is numerically full rank.
 * Gram matrix scaled to unit diagonal, then Cholesky: full rank ⇔ PD, and the
 * smallest Cholesky pivot must stay above 1e-4 so near-collinear draws are
 * rejected during generation (used by datasetArb).
 */
export function isFullRankX(X: number[][]): boolean {
  const n = X.length;
  const k = n > 0 ? X[0]!.length : 0;
  const p = k + 1; // intercept + k predictors
  if (n <= p) return false;

  // Symmetric Gram matrix of [1 | X].
  const G: Float64Array[] = Array.from({ length: p }, () => new Float64Array(p));
  for (const r of X) {
    for (let a = 0; a < p; a++) {
      const va = a === 0 ? 1 : r[a - 1]!;
      for (let b = a; b < p; b++) {
        const vb = b === 0 ? 1 : r[b - 1]!;
        G[a]![b]! += va * vb;
      }
    }
  }
  for (let a = 0; a < p; a++) {
    for (let b = 0; b < a; b++) {
      G[a]![b]! = G[b]![a]!;
    }
  }

  // Scale to unit diagonal (correlation-like) so the pivot threshold is
  // independent of column magnitudes.
  const d: number[] = [];
  for (let a = 0; a < p; a++) {
    const s = Math.sqrt(G[a]![a]!);
    if (!(s > 0)) return false;
    d.push(s);
  }

  // Absolute-scale guard: a column whose variance is numerically zero
  // (all values ~1e-160) normalizes to a well-conditioned correlation
  // matrix but is rank-deficient in the raw design matrix. Reject it.
  for (let j = 1; j < p; j++) {
    let mean = 0;
    for (const r of X) mean += r[j - 1]!;
    mean /= n;
    let variance = 0;
    for (const r of X) {
      const dd = r[j - 1]! - mean;
      variance += dd * dd;
    }
    variance /= Math.max(n - 1, 1);
    if (variance < 1e-6) return false; // sd < 1e-3: numerically constant
  }
  const C: Float64Array[] = G.map((row, a) => {
    const out = new Float64Array(p);
    for (let b = 0; b < p; b++) out[b] = row[b]! / (d[a]! * d[b]!);
    return out;
  });

  const L = cholesky(C);
  if (L === null) return false;

  let minPivot = Infinity;
  for (let i = 0; i < p; i++) {
    minPivot = Math.min(minPivot, L[i]![i]! * L[i]![i]!);
  }
  return minPivot > 1e-4;
}

/** datasetArb restricted to numerically full-rank design matrices. */
/**
 * A full-rank dataset with a BINARY 0/1 outcome generated from a moderate
 * logistic model, so IRLS converges and separation never occurs (task 8.4):
 * y_i = 1 ⟺ 0.5·x1 + u_i > 0, with u_i = y_i/5 ∈ [−2, 2] (the continuous
 * draw from datasetArb, rescaled — keeps the generation fully property-based).
 * Both outcome classes must be present for AUC/Brier/EPV to be defined.
 */
export const logisticDatasetArb = datasetArb
  .map(({ n, k, X, y }) => ({
    n,
    k,
    X,
    yb: X.map((r, i) => (0.5 * (r[0] ?? 0) + (y[i] ?? 0) / 5 > 0 ? 1 : 0)),
  }))
  .filter(
    ({ yb }) =>
      yb.some((v) => v === 0) && yb.some((v) => v === 1),
  );
