// Validates: model-engine Requirements 5.1, 5.8
// Property: IRLS converges to a solution of the logistic score equations.
// When fitLogistic returns a usable (non-separated) fit, the gradient
// Xᵀ(y − μ) must be numerically zero, and no returned coefficient may be
// non-finite (NaN/Infinity never propagate into results).
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { datasetArb } from "./arbitraries.js";
import { fitLogistic, expit } from "../../src/engine/fit/logistic.js";
import type { DesignMatrix } from "../../src/engine/data/matrix.js";

const seed = Number(process.env.FC_SEED ?? 0);
fc.configureGlobal({ seed, numRuns: Number(process.env.FC_RUNS ?? 200) });

/** Deterministic hash-based uniform in [0,1) — used as a coin flip. */
function coin(i: number, lp: number): number {
  const s = Math.sin(i * 12.9898 + lp * 4.1414) * 43758.5453;
  return s - Math.floor(s);
}

/** β in [-1, 1] with |β| ≥ 0.05 (modest effects keep separation rare). */
const smallCoeffArb = fc
  .double({ min: -1, max: 1, noNaN: true })
  .filter((b) => Math.abs(b) >= 0.05);

/** Dataset with a known moderate logistic model, both classes present. */
const logisticDataArb = datasetArb.chain(({ n, k, X }) =>
  fc
    .array(smallCoeffArb, { minLength: k + 1, maxLength: k + 1 })
    .map((beta) => {
      const y = X.map((row, i) => {
        let lp = beta[0]!;
        for (let j = 0; j < k; j++) lp += beta[j + 1]! * row[j]!;
        return coin(i, lp) < expit(lp) ? 1 : 0;
      });
      return { n, k, X, y, beta };
    })
    .filter(({ y }) => {
      const ones = y.reduce<number>((a, b) => a + b, 0);
      const frac = ones / y.length;
      return ones > 0 && ones < y.length && frac > 0.05 && frac < 0.95;
    }),
);

function toDesignMatrix(X: number[][], y: number[]): DesignMatrix {
  return {
    X: X.map((r) => Float64Array.from([1, ...r])),
    y: Float64Array.from(y),
    droppedRows: 0,
    columns: [
      { name: "Intercept" },
      ...Array.from({ length: X[0]!.length }, (_, j) => ({ name: `x${j + 1}` })),
    ],
  };
}

describe("logistic IRLS score equations", () => {
  it("at a usable convergence the gradient Xᵀ(y−μ) is numerically zero", () => {
    fc.assert(
      fc.property(logisticDataArb, ({ X, y }) => {
        const dm = toDesignMatrix(X, y);
        const fit = fitLogistic(dm, 12345);

        if (fit.kind === "error") {
          // Typed-error exits are allowed (NOT_CONVERGED, INSUFFICIENT_DATA…)
          // but must carry a non-empty message.
          expect(fit.message.length).toBeGreaterThan(0);
          return;
        }

        // Requirement 5.8: never propagate non-finite estimates.
        for (const c of fit.coefficients) {
          expect(Number.isFinite(c.estimate)).toBe(true);
        }

        if (fit.separationFlag) {
          // Separated fits stop early by design; only require the flag shape.
          expect(fit.safeForNomogram).toBe(false);
          return;
        }

        // Score equations: max_j |Σ_i x_ij (y_i − μ_i)| < tol.
        const n = dm.X.length;
        const p = dm.X[0]!.length;
        const mu = new Float64Array(n);
        for (let i = 0; i < n; i++) {
          let lp = 0;
          for (let j = 0; j < p; j++) {
            lp += dm.X[i]![j]! * fit.coefficients[j]!.estimate;
          }
          mu[i] = expit(lp);
        }
        let maxScore = 0;
        for (let j = 0; j < p; j++) {
          let s = 0;
          for (let i = 0; i < n; i++) {
            s += dm.X[i]![j]! * (dm.y[i]! - mu[i]!);
          }
          maxScore = Math.max(maxScore, Math.abs(s));
        }
        // Newton solves A Δβ = g exactly each step; with max|Δβ| < 1e-8 and
        // Hessian entries of order n·x² ≤ 400·100, the residual gradient is
        // bounded well below this tolerance.
        expect(maxScore).toBeLessThan(0.05);
      }),
      { verbose: true },
    );
  });
});
