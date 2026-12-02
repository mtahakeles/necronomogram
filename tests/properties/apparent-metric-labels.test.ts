// Validates: model-engine Requirement 4.5
// Property 5: Apparent metric labelling invariant (OLS half).
// Every in-sample metric key in the fit result's `metrics` object contains
// the substring "apparent". Cross-validated keys (cvRMSE, cvFoldsUsed) are
// excluded — they are not apparent metrics and must not be required to carry
// the prefix. The logistic half (task 8.4) appends its own describe block.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { datasetArb, logisticDatasetArb } from "./arbitraries.js";
import { fitOLS } from "../../src/engine/fit/ols.js";
import { fitLogistic } from "../../src/engine/fit/logistic.js";
import type { DesignMatrix } from "../../src/engine/data/matrix.js";

/** The known in-sample metric key names for OLS (Req 4.3, 4.5). */
const OLS_IN_SAMPLE_KEYS = [
  "apparentR2",
  "apparentAdjR2",
  "apparentRMSE",
] as const;

describe("Property 5: Apparent metric labelling (OLS)", () => {
  it("every in-sample metric key contains 'apparent'", () => {
    fc.assert(
      fc.property(datasetArb, ({ k, X, y }) => {
        // Same assembly as ols-normal-equations.test.ts: intercept column,
        // full-rank draws guaranteed by datasetArb's generation check.
        const dm: DesignMatrix = {
          X: X.map((r) => Float64Array.from([1, ...r])),
          y: Float64Array.from(y),
          droppedRows: 0,
          columns: [
            { name: "Intercept" },
            ...Array.from({ length: k }, (_, j) => ({ name: `x${j}` })),
          ],
        };

        const res = fitOLS(dm, 12345);
        if (res.kind === "error") return true; // degenerate draw

        const keys = Object.keys(res.metrics);

        // The three known in-sample metrics exist and all carry the prefix.
        for (const key of OLS_IN_SAMPLE_KEYS) {
          expect(keys).toContain(key);
        }
        expect(
          keys.filter((key) => key.startsWith("apparent")).length,
        ).toBeGreaterThanOrEqual(OLS_IN_SAMPLE_KEYS.length);

        // Any R2 / AdjR2 / RMSE variant key must carry the prefix; the only
        // non-apparent keys allowed are the cross-validated ones.
        const cvKeys = new Set(["cvRMSE", "cvFoldsUsed"]);
        for (const key of keys) {
          if (cvKeys.has(key)) continue;
          expect(key.startsWith("apparent")).toBe(true);
        }

        // In-sample values are finite numbers (honest, computed numbers).
        for (const key of OLS_IN_SAMPLE_KEYS) {
          const v = (res.metrics as unknown as Record<string, unknown>)[key];
          expect(typeof v).toBe("number");
          expect(Number.isFinite(v as number)).toBe(true);
        }
      }),
    );
  });
});

// ------------------------------------------------------------------ logistic half (task 8.4)

/** The known in-sample metric key names for logistic (Req 4.5, 6.5). */
const LOGISTIC_IN_SAMPLE_KEYS = [
  "apparentAUC",
  "apparentBrier",
] as const;

/** Keys that are legitimately NOT apparent (cross-validated or structural). */
const LOGISTIC_NON_APPARENT_KEYS = new Set([
  "cvAUC",
  "cvFoldsUsed",
  "epv",
  "lowEpvWarning",
]);

/** Build a logistic DesignMatrix from a binary-outcome dataset draw. */
function toLogisticDesignMatrix({
  k,
  X,
  yb,
}: {
  k: number;
  X: number[][];
  yb: number[];
}): DesignMatrix {
  return {
    X: X.map((r) => Float64Array.from([1, ...r])),
    y: Float64Array.from(yb),
    droppedRows: 0,
    columns: [
      { name: "Intercept" },
      ...Array.from({ length: k }, (_, j) => ({ name: `x${j}` })),
    ],
    positiveClass: "1",
  };
}

describe("Property 5: Apparent metric labelling (logistic)", () => {
  it("every in-sample metric key contains 'apparent'", () => {
    let exercised = 0;
    fc.assert(
      fc.property(logisticDatasetArb, (draw) => {
        const dm = toLogisticDesignMatrix(draw);

        const res = fitLogistic(dm, 12345);
        if (res.kind === "error") return true; // degenerate draw (should not occur: moderate model)
        exercised++;

        const keys = Object.keys(res.metrics);

        // The two known in-sample metrics exist and carry the prefix.
        for (const key of LOGISTIC_IN_SAMPLE_KEYS) {
          expect(keys).toContain(key);
        }
        expect(
          keys.filter((key) => key.startsWith("apparent")).length,
        ).toBeGreaterThanOrEqual(LOGISTIC_IN_SAMPLE_KEYS.length);

        // Only cross-validated / structural keys may omit the prefix.
        for (const key of keys) {
          if (LOGISTIC_NON_APPARENT_KEYS.has(key)) continue;
          expect(key.startsWith("apparent")).toBe(true);
        }

        // In-sample values are finite, computed numbers in [0, 1]
        // (honest numbers; AUC and Brier are probabilities).
        const m = res.metrics;
        expect(Number.isFinite(m.apparentAUC)).toBe(true);
        expect(m.apparentAUC).toBeGreaterThanOrEqual(0);
        expect(m.apparentAUC).toBeLessThanOrEqual(1);
        expect(Number.isFinite(m.apparentBrier)).toBe(true);
        expect(m.apparentBrier).toBeGreaterThanOrEqual(0);
        expect(m.apparentBrier).toBeLessThanOrEqual(1);

        // EPV and its warning flag are consistent with each other (Req 6.5).
        expect(Number.isFinite(m.epv)).toBe(true);
        expect(typeof m.lowEpvWarning).toBe("boolean");
        expect(m.lowEpvWarning).toBe(m.epv < 10);

        // Cross-validated keys are well-formed: cvAUC in [0,1] or null,
        // cvFoldsUsed an integer in [0, 5].
        if (m.cvAUC !== null) {
          expect(m.cvAUC).toBeGreaterThanOrEqual(0);
          expect(m.cvAUC).toBeLessThanOrEqual(1);
        }
        expect(Number.isInteger(m.cvFoldsUsed)).toBe(true);
        expect(m.cvFoldsUsed).toBeGreaterThanOrEqual(0);
        expect(m.cvFoldsUsed).toBeLessThanOrEqual(5);
      }),
    );
    // The moderate-model generator must produce real fits, not skips.
    expect(exercised).toBeGreaterThan(0);
  });
});

