// Validates: model-engine Requirement 6.1, 6.3, 6.4, 6.6

import { describe, it, expect } from "vitest";
import * as fc from "fast-check";
import {
  computeAUC,
  computeBrier,
  computeEPV,
} from "../../src/engine/fit/metrics.js";
import type { DesignMatrix } from "../../src/engine/data/matrix.js";

/**
 * Property: metrics computations agree with their definitional formulas.
 *
 * - AUC (mid-rank, O(n log n)) equals the brute-force Mann–Whitney sum
 *   Σ_{i:y=1} Σ_{j:y=0} [I(p_i>p_j) + 0.5·I(p_i=p_j)] / (n1·n0),
 *   including heavy ties and degenerate one-class samples (NaN).
 * - Brier equals the definitional mean of (p − y)².
 * - EPV equals min(n1, n0) / p_predictors with the warning iff EPV < 10.
 *
 * Validates: Requirements 6.1, 6.3, 6.4, 6.6
 */

/** Probabilities in [0, 1], quantised to 1/8 so ties occur often. */
const probArb = fc
  .integer({ min: 0, max: 8 })
  .map((k) => k / 8);

/** A (probs, labels) pair of equal length n in [2, 60], labels in {0,1}. */
const probsLabelsArb = fc
  .integer({ min: 2, max: 60 })
  .chain((n) =>
    fc
      .tuple(
        fc.array(probArb, { minLength: n, maxLength: n }),
        fc.array(fc.constantFrom(0, 1), { minLength: n, maxLength: n }),
      )
      .map(([probs, labels]) => ({
        probs: Float64Array.from(probs),
        labels: Float64Array.from(labels),
      })),
  );

/** Brute-force O(n²) Mann–Whitney AUC (the definitional formula). */
function bruteForceAUC(probs: Float64Array, labels: Float64Array): number {
  let n1 = 0;
  let n0 = 0;
  for (const y of labels) {
    if (y === 1) n1++;
    else n0++;
  }
  if (n1 === 0 || n0 === 0) return NaN;
  let acc = 0;
  for (let i = 0; i < probs.length; i++) {
    if (labels[i]! !== 1) continue;
    for (let j = 0; j < probs.length; j++) {
      if (labels[j]! !== 0) continue;
      const pi = probs[i]!;
      const pj = probs[j]!;
      if (pi > pj) acc += 1;
      else if (pi === pj) acc += 0.5;
    }
  }
  return acc / (n1 * n0);
}

describe("Property: AUC/Brier/EPV match their definitional formulas", () => {
  it("computeAUC equals the brute-force Mann–Whitney sum (ties included)", () => {
    fc.assert(
      fc.property(probsLabelsArb, ({ probs, labels }) => {
        const fast = computeAUC(probs, labels);
        const brute = bruteForceAUC(probs, labels);
        if (Number.isNaN(brute)) {
          // One-class sample: the fast implementation must also be NaN.
          expect(Number.isNaN(fast)).toBe(true);
        } else {
          expect(Math.abs(fast - brute)).toBeLessThanOrEqual(1e-9);
          // AUC is a probability.
          expect(fast).toBeGreaterThanOrEqual(0);
          expect(fast).toBeLessThanOrEqual(1);
        }
      }),
    );
  });

  it("computeBrier equals the definitional mean of (p − y)²", () => {
    fc.assert(
      fc.property(probsLabelsArb, ({ probs, labels }) => {
        const fast = computeBrier(probs, labels);
        let sum = 0;
        for (let i = 0; i < probs.length; i++) {
          const e = probs[i]! - labels[i]!;
          sum += e * e;
        }
        expect(Math.abs(fast - sum / probs.length)).toBeLessThanOrEqual(1e-12);
        expect(fast).toBeGreaterThanOrEqual(0);
        expect(fast).toBeLessThanOrEqual(1);
      }),
    );
  });

  it("computeEPV = min(n1, n0)/p_predictors with warning iff EPV < 10", () => {
    const epvCaseArb = fc
      .tuple(
        fc.integer({ min: 0, max: 300 }), // n1
        fc.integer({ min: 0, max: 300 }), // n0
        fc.integer({ min: 0, max: 12 }), // p_predictors (0 = intercept only)
      )
      .map(([n1, n0, pPredictors]) => {
        const n = n1 + n0;
        const y = new Float64Array(n);
        for (let i = 0; i < n1; i++) y[i] = 1;
        const columns = Array.from({ length: pPredictors + 1 }, (_, j) => ({
          name: j === 0 ? "Intercept" : `x${j}`,
        }));
        const dm: DesignMatrix = {
          X: Array.from({ length: n }, () => new Float64Array(pPredictors + 1)),
          y,
          droppedRows: 0,
          columns,
        };
        return { dm, n1, n0, pPredictors };
      });

    fc.assert(
      fc.property(epvCaseArb, ({ dm, n1, n0, pPredictors }) => {
        const { epv, lowEpvWarning } = computeEPV(dm);
        if (pPredictors === 0) {
          // No predictors: EPV undefined, treated as unbounded.
          expect(epv).toBe(Infinity);
          expect(lowEpvWarning).toBe(false);
          return;
        }
        const smaller = Math.min(n1, n0);
        const expected = smaller / pPredictors;
        expect(Math.abs(epv - expected)).toBeLessThanOrEqual(1e-12);
        expect(lowEpvWarning).toBe(expected < 10);
      }),
    );
  });
});
