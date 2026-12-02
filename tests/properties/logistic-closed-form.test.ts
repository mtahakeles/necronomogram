// Validates: model-engine Requirement 5.1, 5.7

import { describe, it, expect } from "vitest";
import * as fc from "fast-check";
import { table2x2Arb } from "./arbitraries.js";
import { fitLogistic } from "../../src/engine/fit/logistic.js";
import type { DesignMatrix } from "../../src/engine/data/matrix.js";

/**
 * Property 1: Logistic 2×2 closed form
 *
 * For any binary predictor x ∈ {0, 1} and binary outcome y ∈ {0, 1} where all
 * four cells of the 2×2 contingency table are non-zero (n00, n01, n10, n11 > 0),
 * the IRLS intercept SHALL equal log(n01 / n00) and the slope SHALL equal
 * log((n11 · n00) / (n10 · n01)), each within an absolute tolerance of 1e-7.
 *
 * The design matrix is constructed by hand (intercept column + raw 0/1 predictor
 * column) rather than through buildDesignMatrix, since the closed-form derivation
 * assumes the predictor is a plain 0/1 numeric column.
 *
 * Validates: Requirements 5.1, 5.7
 */

/**
 * Build a DesignMatrix directly from a 2×2 contingency table.
 * Rows are grouped deterministically:
 *   n00 rows with x=0, y=0
 *   n01 rows with x=0, y=1
 *   n10 rows with x=1, y=0
 *   n11 rows with x=1, y=1
 * Each row is a Float64Array [1, x] (intercept + predictor).
 */
function buildDMFromTable(
  n00: number,
  n01: number,
  n10: number,
  n11: number,
): DesignMatrix {
  const n = n00 + n01 + n10 + n11;
  const X: Float64Array[] = [];
  const y = new Float64Array(n);
  let idx = 0;

  for (let i = 0; i < n00; i++, idx++) {
    X.push(new Float64Array([1, 0]));
    y[idx] = 0;
  }
  for (let i = 0; i < n01; i++, idx++) {
    X.push(new Float64Array([1, 0]));
    y[idx] = 1;
  }
  for (let i = 0; i < n10; i++, idx++) {
    X.push(new Float64Array([1, 1]));
    y[idx] = 0;
  }
  for (let i = 0; i < n11; i++, idx++) {
    X.push(new Float64Array([1, 1]));
    y[idx] = 1;
  }

  return {
    X,
    y,
    droppedRows: 0,
    columns: [{ name: "Intercept" }, { name: "x" }],
  };
}

describe("Property 1: Logistic 2×2 closed form", () => {
  it("IRLS intercept = log(n01/n00) and slope = log((n11·n00)/(n10·n01)) within 1e-7", () => {
    fc.assert(
      fc.property(table2x2Arb, ({ n00, n01, n10, n11 }) => {
        const dm = buildDMFromTable(n00, n01, n10, n11);
        const result = fitLogistic(dm, 42);

        // Must not be an EngineError — all cells > 0, so no separation
        expect(result.kind).toBe("logistic");
        if (result.kind !== "logistic") return;

        // No separation with all cells positive
        expect(result.separationFlag).toBe(false);

        // Closed-form values
        const expectedIntercept = Math.log(n01 / n00);
        const expectedSlope = Math.log((n11 * n00) / (n10 * n01));

        const intercept = result.coefficients[0]!.estimate;
        const slope = result.coefficients[1]!.estimate;

        expect(
          Math.abs(intercept - expectedIntercept),
          `intercept: got ${intercept}, expected ${expectedIntercept} (n00=${n00}, n01=${n01})`,
        ).toBeLessThanOrEqual(1e-7);

        expect(
          Math.abs(slope - expectedSlope),
          `slope: got ${slope}, expected ${expectedSlope} (n10=${n10}, n11=${n11})`,
        ).toBeLessThanOrEqual(1e-7);
      }),
      { numRuns: 200 },
    );
  });
});
