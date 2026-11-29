// Shared fast-check arbitraries for the model-engine spec.
// These generators are imported by the property tests in tasks 4.5, 6.2 and 7.3.
import * as fc from "fast-check";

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

/** A synthetic dataset for fitting: n in [50, 400], k in [1, 6], X with n rows of k values, y of length n. */
export const datasetArb = fc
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

/** A valid 2×2 contingency table (all cells in [1, 100]) for the logistic closed-form property. */
export const table2x2Arb = fc.record({
  n00: fc.integer({ min: 1, max: 100 }),
  n01: fc.integer({ min: 1, max: 100 }),
  n10: fc.integer({ min: 1, max: 100 }),
  n11: fc.integer({ min: 1, max: 100 }),
});

/** z values in [-30, 30] for the expit/logit round-trip property. */
export const zArb = finiteDouble(-30, 30);
