// Validates: model-engine Requirements 4.5, 6.5, 7.5
// Cross-validated metrics are deterministic: the same design matrix and seed
// produce identical cvAUC / cvRMSE and fold counts on repeated fits.
import { describe, expect, it } from "vitest";
import { fitOLS } from "../../src/engine/fit/ols.js";
import { fitLogistic } from "../../src/engine/fit/logistic.js";
import type { DesignMatrix } from "../../src/engine/data/matrix.js";

const n = 60;
const X = Array.from({ length: n }, (_, i) =>
  Float64Array.from([1, (i - n / 2) / 10]),
);
const yBin = Float64Array.from(
  X.map((r, i) => (r[1]! > 0 || i % 7 === 0 ? 1 : 0)),
);
const yLin = Float64Array.from(X.map((r, i) => 2 * r[1]! + (i % 3) - 1));
const columns = [{ name: "Intercept" }, { name: "x1" }];
const dmL: DesignMatrix = { X, y: yBin, droppedRows: 0, columns };
const dmO: DesignMatrix = { X, y: yLin, droppedRows: 0, columns };

describe("CV determinism (Req 4.5, 6.5, 7.5)", () => {
  it("logistic cvAUC and cvFoldsUsed are identical across runs with the same seed", () => {
    const a = fitLogistic(dmL, 42);
    const b = fitLogistic(dmL, 42);
    if (a.kind !== "logistic" || b.kind !== "logistic") {
      throw new Error("expected logistic results");
    }
    expect(b.metrics.cvAUC).toBe(a.metrics.cvAUC);
    expect(b.metrics.cvFoldsUsed).toBe(a.metrics.cvFoldsUsed);
    // Sanity: with 60 rows and both classes well populated, all 5 folds
    // should succeed and produce a finite AUC.
    expect(a.metrics.cvFoldsUsed).toBe(5);
    expect(a.metrics.cvAUC).not.toBeNull();
    expect(Number.isFinite(a.metrics.cvAUC)).toBe(true);
  });

  it("a different seed may permute folds but stays finite/null", () => {
    const a = fitLogistic(dmL, 42);
    const c = fitLogistic(dmL, 1234);
    if (a.kind !== "logistic" || c.kind !== "logistic") {
      throw new Error("expected logistic results");
    }
    if (c.metrics.cvAUC !== null) {
      expect(Number.isFinite(c.metrics.cvAUC)).toBe(true);
      expect(c.metrics.cvAUC).toBeGreaterThan(0);
      expect(c.metrics.cvAUC).toBeLessThan(1);
    }
  });

  it("OLS cvRMSE and cvFoldsUsed are identical across runs with the same seed", () => {
    const a = fitOLS(dmO, 42);
    const b = fitOLS(dmO, 42);
    if (a.kind !== "ols" || b.kind !== "ols") {
      throw new Error("expected ols results");
    }
    expect(b.metrics.cvRMSE).toBe(a.metrics.cvRMSE);
    expect(b.metrics.cvFoldsUsed).toBe(a.metrics.cvFoldsUsed);
    expect(a.metrics.cvFoldsUsed).toBe(5);
    expect(a.metrics.cvRMSE).not.toBeNull();
    expect(a.metrics.cvRMSE).toBeGreaterThan(0);
  });
});
