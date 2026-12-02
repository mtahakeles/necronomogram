// Validates: model-engine Requirement 7.5
// Property 6: Deterministic fit reproducibility (OLS half).
// Running fitOLS twice with the SAME seed on the same DesignMatrix yields
// identical results (coefficients, metrics, droppedRows, cvSeed). Different
// seeds may differ in cvRMSE — determinism is per-seed. The logistic half
// (task 8.4) appends its own describe block.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { datasetArb, logisticDatasetArb } from "./arbitraries.js";
import { fitOLS } from "../../src/engine/fit/ols.js";
import { fitLogistic } from "../../src/engine/fit/logistic.js";
import type { DesignMatrix } from "../../src/engine/data/matrix.js";

/** Assemble a DesignMatrix exactly as in ols-normal-equations.test.ts. */
function toDesignMatrix({
  k,
  X,
  y,
}: {
  k: number;
  X: number[][];
  y: number[];
}): DesignMatrix {
  return {
    X: X.map((r) => Float64Array.from([1, ...r])),
    y: Float64Array.from(y),
    droppedRows: 0,
    columns: [
      { name: "Intercept" },
      ...Array.from({ length: k }, (_, j) => ({ name: `x${j}` })),
    ],
  };
}

describe("Property 6: Deterministic fit (OLS)", () => {
  it("same seed reproduces the exact same fit result", () => {
    fc.assert(
      fc.property(datasetArb, ({ k, X, y }) => {
        const dm = toDesignMatrix({ k, X, y });

        const seed = 987654321;
        const run1 = fitOLS(dm, seed);
        const run2 = fitOLS(dm, seed);
        if (run1.kind === "error") return true; // degenerate draw
        if (run2.kind === "error") {
          // Same input, same seed — an error on the second run but not the
          // first would itself violate determinism.
          throw new Error(
            "fitOLS errored on the second identical run but not the first",
          );
        }

        // JSON-serializable structure check, then deep equality of the whole
        // result: coefficients, metrics, droppedRows, cvSeed.
        expect(() => JSON.stringify(run1)).not.toThrow();
        expect(run1).toEqual(run2);
        expect(run1.cvSeed).toBe(run2.cvSeed);
        expect(run1.droppedRows).toBe(run2.droppedRows);
        expect(run1.metrics).toEqual(run2.metrics);
        expect(run1.coefficients).toEqual(run2.coefficients);
      }),
    );
  });

  it("cvSeed is echoed back; different seeds keep the result well-formed", () => {
    fc.assert(
      fc.property(datasetArb, ({ k, X, y }) => {
        const dm = toDesignMatrix({ k, X, y });

        const a = fitOLS(dm, 111111);
        if (a.kind === "error") return true;

        // The seed is stored so the certificate can reproduce folds.
        expect(a.cvSeed).toBe(111111);

        // A different seed yields a well-formed result; cvRMSE may or may
        // not change (determinism is per-seed, not across seeds), but the
        // apparent metrics must be identical (they do not depend on the seed).
        const b = fitOLS(dm, 222222);
        if (b.kind === "error") return true;
        expect(b.cvSeed).toBe(222222);
        expect(b.metrics.apparentR2).toBe(a.metrics.apparentR2);
        expect(b.metrics.apparentAdjR2).toBe(a.metrics.apparentAdjR2);
        expect(b.metrics.apparentRMSE).toBe(a.metrics.apparentRMSE);
      }),
    );
  });
});

// ------------------------------------------------------------------ logistic half (task 8.4)

describe("Property 6: Deterministic fit (logistic)", () => {
  it("same seed reproduces the exact same fitLogistic result", () => {
    fc.assert(
      fc.property(logisticDatasetArb, (draw) => {
        const dm: DesignMatrix = {
          X: draw.X.map((r) => Float64Array.from([1, ...r])),
          y: Float64Array.from(draw.yb),
          droppedRows: 0,
          columns: [
            { name: "Intercept" },
            ...Array.from({ length: draw.k }, (_, j) => ({ name: `x${j}` })),
          ],
          positiveClass: "1",
        };

        const seed = 24680;
        const run1 = fitLogistic(dm, seed);
        const run2 = fitLogistic(dm, seed);
        if (run1.kind === "error") return true; // degenerate draw
        if (run2.kind === "error") {
          throw new Error(
            "fitLogistic errored on the second identical run but not the first",
          );
        }

        // Deep equality of the whole result: coefficients, metrics
        // (including the seeded cross-validated cvAUC / cvFoldsUsed),
        // droppedRows, cvSeed and positiveClass.
        expect(run1).toEqual(run2);
        expect(run1.cvSeed).toBe(run2.cvSeed);
        expect(run1.cvSeed).toBe(seed);
        expect(run1.droppedRows).toBe(run2.droppedRows);
        expect(run1.positiveClass).toBe(run2.positiveClass);
        expect(run1.positiveClass).toBe("1");
        expect(run1.metrics).toEqual(run2.metrics);
        expect(run1.coefficients).toEqual(run2.coefficients);
        expect(run1.coefficients.length).toBe(draw.k + 1);
      }),
    );
  });

  it("different seeds keep apparent metrics identical; cvSeed is echoed", () => {
    fc.assert(
      fc.property(logisticDatasetArb, (draw) => {
        const dm: DesignMatrix = {
          X: draw.X.map((r) => Float64Array.from([1, ...r])),
          y: Float64Array.from(draw.yb),
          droppedRows: 0,
          columns: [
            { name: "Intercept" },
            ...Array.from({ length: draw.k }, (_, j) => ({ name: `x${j}` })),
          ],
          positiveClass: "1",
        };

        const a = fitLogistic(dm, 111111);
        if (a.kind === "error") return true;

        // The seed is stored so the certificate can reproduce folds.
        expect(a.cvSeed).toBe(111111);

        // A different seed yields a well-formed result; cvAUC may or may
        // not change (determinism is per-seed), but the apparent metrics
        // and the point estimates do not depend on the CV seed.
        const b = fitLogistic(dm, 222222);
        if (b.kind === "error") return true;
        expect(b.cvSeed).toBe(222222);
        expect(b.metrics.apparentAUC).toBe(a.metrics.apparentAUC);
        expect(b.metrics.apparentBrier).toBe(a.metrics.apparentBrier);
        expect(b.metrics.epv).toBe(a.metrics.epv);
        expect(b.coefficients).toEqual(a.coefficients);
      }),
    );
  });
});

