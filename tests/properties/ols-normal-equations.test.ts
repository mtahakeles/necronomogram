// Validates: model-engine Requirement 4.1, 4.6
// Property 2: OLS normal equations — for any full-rank design matrix, the
// residual vector e = y − Xβ is orthogonal to every column of X:
// ||Xᵀe||∞ < 1e-8 · ||X||_F.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { datasetArb } from "./arbitraries.js";
import { fitOLS } from "../../src/engine/fit/ols.js";
import type { DesignMatrix } from "../../src/engine/data/matrix.js";

/** Frobenius norm of the design matrix X (dimensionless). */
function frobenius(X: Float64Array[]): number {
  let s = 0;
  for (const row of X) for (const v of row) s += v * v;
  return Math.sqrt(s);
}

describe("Property 2: OLS normal equations", () => {
  it("residuals are orthogonal to every column of X", () => {
    fc.assert(
      fc.property(datasetArb, ({ n, k, X, y }) => {
        // Design matrix with the intercept column prepended (column 0).
        const dm: DesignMatrix = {
          X: X.map((r) => Float64Array.from([1, ...r])),
          y: Float64Array.from(y),
          droppedRows: 0,
          columns: [
            { name: "Intercept" },
            ...Array.from({ length: k }, (_, j) => ({ name: `x${j}` })),
          ],
        };

        // datasetArb guarantees a numerically full-rank, well-
        // conditioned [1 | X]; the fit must therefore always succeed.
        const res = fitOLS(dm, 12345);
        expect(res.kind).toBe("ols");
        if (res.kind !== "ols") return;

        const p = dm.X[0]!.length;
        const beta = Float64Array.from(
          res.coefficients.map((c) => c.estimate),
        );
        const e = new Float64Array(n);
        for (let i = 0; i < n; i++) {
          let yh = 0;
          for (let j = 0; j < p; j++) yh += dm.X[i]![j]! * beta[j]!;
          e[i] = dm.y[i]! - yh;
        }

        // ||X^T e||_inf must be < 1e-8 * ||X||_F.
        let maxXte = 0;
        for (let j = 0; j < p; j++) {
          let dot = 0;
          for (let i = 0; i < n; i++) dot += dm.X[i]![j]! * e[i]!;
          maxXte = Math.max(maxXte, Math.abs(dot));
        }
        const tol = 1e-8 * frobenius(dm.X);
        expect(maxXte).toBeLessThan(tol);
      }),
    );
  });
});
