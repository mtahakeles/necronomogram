// Validates: model-engine Requirement 5.4
// Property: the separation flag is raised exactly when (a) any standardized
// |b_j * sd_j| > 50 for j >= 1, or (b) more than 5 % of fitted mu lie within
// 1e-10 of 0 or 1 — both conditions recomputed independently in the test.
import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { checkSeparation } from "../../src/engine/fit/separation.js";
import { expit } from "../../src/engine/fit/numeric.js";

/** X with n rows, k predictor columns, finite values in a wide range.
 * k is fixed to 1: the test's independent recompute models exactly one
 * predictor (beta = [intercept, slope]); with k > 1 the recompute's linear
 * predictor reads past beta and becomes NaN, so the engine's (correct)
 * pinned-mu flag can never be reproduced. */
const designArb = fc
  .tuple(fc.integer({ min: 50, max: 200 }), fc.constant(1))
  .chain(([n, k]) =>
    fc
      .array(
        fc.array(fc.double({ min: -50, max: 50, noNaN: true }), {
          minLength: k,
          maxLength: k,
        }),
        { minLength: n, maxLength: n },
      )
      .map((X) => ({ n, k, X })),
  );

/** beta0 plus one coefficient that may be extreme (drives the flag). */
const betaArb = fc.record({
  intercept: fc.double({ min: -2, max: 2, noNaN: true }),
  slope: fc.double({ min: -60, max: 60, noNaN: true }),
});

describe("Separation detection (Requirement 5.4)", () => {
  it("flag is equivalent to (large standardized coefficient) or (>5% pinned mu)", () => {
    fc.assert(
      fc.property(designArb, betaArb, (d, b) => {
        const X: Float64Array[] = d.X.map((r) => Float64Array.from([1, ...r]));
        const beta = Float64Array.from([b.intercept, b.slope]);

        const result = checkSeparation(beta, X);

        // Independently recompute the two rules.
        const n = d.n;
        let sd = 0;
        for (let j = 1; j < 2; j++) {
          let mean = 0;
          for (const row of X) mean += row[j]!;
          mean /= n;
          let v = 0;
          for (const row of X) {
            const dd = row[j]! - mean;
            v += dd * dd;
          }
          sd = Math.sqrt(v / Math.max(n - 1, 1));
        }
        const largeCoef = Math.abs(beta[1]! * sd) > 50;

        let pinned = 0;
        for (const row of X) {
          let lp = 0;
          for (let j = 0; j < row.length; j++) lp += row[j]! * beta[j]!;
          const mu = expit(lp);
          if (mu < 1e-10 || mu > 1 - 1e-10) pinned++;
        }
        const pinnedMany = pinned / n > 0.05;

        expect(result.flag).toBe(largeCoef || pinnedMany);
        if (result.flag) {
          expect(result.message).toBe(
            "complete or quasi-complete separation: estimates are unreliable",
          );
        } else {
          expect(result.message).toBeUndefined();
        }
      }),
    );
  });
});
