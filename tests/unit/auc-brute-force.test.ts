// Validates: model-engine Requirements 6.1, 6.2, 6.3, 6.4
// Example-based unit tests for computeAUC, computeBrier, computeEPV.
// The property-based counterpart (brute force across generated inputs) lives
// in tests/properties/metrics-auc-brier.test.ts; these tests pin down
// hand-computed examples and documented edge cases.

import { describe, expect, it } from "vitest";
import {
  computeAUC,
  computeBrier,
  computeEPV,
} from "../../src/engine/fit/metrics.js";
import type { DesignMatrix } from "../../src/engine/data/matrix.js";

/** Brute-force O(n²) Mann–Whitney AUC: I(p1>p0) + 0.5·I(p1===p0). */
function bruteForceAUC(probs: Float64Array, labels: Float64Array): number {
  let n1 = 0;
  let n0 = 0;
  for (const y of labels) {
    if (y === 1) n1++;
    else if (y === 0) n0++;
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

describe("AUC brute-force agreement (Req 6.1)", () => {
  it("n=10 dataset, 5 ones / 5 zeros, no ties", () => {
    const probs = Float64Array.from([
      0.1, 0.4, 0.35, 0.8, 0.65, 0.9, 0.3, 0.55, 0.75, 0.45,
    ]);
    const labels = Float64Array.from([0, 1, 0, 1, 0, 1, 0, 1, 1, 0]);
    const expected = bruteForceAUC(probs, labels);
    // Hand check: pairs (pos, neg) where pos prob > neg prob.
    // Positives: 0.4, 0.8, 0.9, 0.55, 0.75. Negatives: 0.1, 0.35, 0.65, 0.3, 0.45.
    // 0.4 beats {0.1,0.35,0.3} = 3; 0.8 beats all 5; 0.9 beats all 5;
    // 0.55 beats {0.1,0.35,0.3,0.45} = 4; 0.75 beats {0.1,0.35,0.65,0.3,0.45} = 5.
    // Total 22 of 25 → AUC = 0.88.
    expect(expected).toBeCloseTo(22 / 25, 12);
    expect(Math.abs(computeAUC(probs, labels) - expected)).toBeLessThanOrEqual(
      1e-12,
    );
  });

  it("tie between a positive and a negative contributes 0.5", () => {
    // 0.5 appears twice: once labelled 1, once labelled 0 → that pair adds 0.5.
    const probs = Float64Array.from([0.2, 0.5, 0.7, 0.5, 0.1, 0.9]);
    const labels = Float64Array.from([0, 1, 1, 0, 0, 1]);
    // Positives: 0.5, 0.7, 0.9. Negatives: 0.2, 0.5, 0.1.
    // 0.5 > {0.2, 0.1} = 2, ties 0.5 → +0.5 → 2.5
    // 0.7 > all 3 = 3; 0.9 > all 3 = 3. Total 8.5 / 9.
    const expected = bruteForceAUC(probs, labels);
    expect(expected).toBeCloseTo(8.5 / 9, 12);
    expect(Math.abs(computeAUC(probs, labels) - expected)).toBeLessThanOrEqual(
      1e-12,
    );
  });

  it("perfect separation gives AUC 1; reversed gives 0", () => {
    const p1 = Float64Array.from([0.1, 0.2, 0.3, 0.8, 0.9, 0.95]);
    const y1 = Float64Array.from([0, 0, 0, 1, 1, 1]);
    expect(computeAUC(p1, y1)).toBeCloseTo(1, 12);
    expect(computeAUC(p1, Float64Array.from([1, 1, 1, 0, 0, 0]))).toBeCloseTo(
      0,
      12,
    );
  });

  it("one-class labels return NaN (Req 6.1 degenerate guard)", () => {
    const probs = Float64Array.from([0.1, 0.4, 0.9]);
    expect(Number.isNaN(computeAUC(probs, Float64Array.from([1, 1, 1])))).toBe(
      true,
    );
    expect(Number.isNaN(computeAUC(probs, Float64Array.from([0, 0, 0])))).toBe(
      true,
    );
  });
});

describe("Brier score hand-computed (Req 6.3)", () => {
  it("probs [0.9,0.3,0.6,0.2], labels [1,0,0,1] → 0.275", () => {
    const probs = Float64Array.from([0.9, 0.3, 0.6, 0.2]);
    const labels = Float64Array.from([1, 0, 0, 1]);
    // (0.01 + 0.09 + 0.36 + 0.64) / 4 = 0.275
    expect(Math.abs(computeBrier(probs, labels) - 0.275)).toBeLessThanOrEqual(
      1e-12,
    );
  });

  it("perfect and worst predictions", () => {
    const p = Float64Array.from([0, 1, 0]);
    const yOk = Float64Array.from([0, 1, 0]);
    const yBad = Float64Array.from([1, 0, 1]);
    expect(computeBrier(p, yOk)).toBeCloseTo(0, 12);
    expect(computeBrier(p, yBad)).toBeCloseTo(1, 12);
  });
});

/** Build a hand-made DesignMatrix: n rows, 1 intercept + pPredictors columns, given y. */
function makeDM(y: Float64Array, pPredictors: number): DesignMatrix {
  const columns = Array.from({ length: pPredictors + 1 }, (_, j) => ({
    name: j === 0 ? "Intercept" : `x${j}`,
  }));
  return {
    X: Array.from({ length: y.length }, () =>
      Float64Array.from({ length: pPredictors + 1 }, (__, j) =>
        j === 0 ? 1 : 0,
      ),
    ),
    y,
    droppedRows: 0,
    columns,
  };
}

describe("EPV uses the smaller class (Req 6.4)", () => {
  it("290 events / 10 non-events, 29 predictors: epv = 10/29, warning true", () => {
    const y = new Float64Array(300);
    for (let i = 0; i < 290; i++) y[i] = 1; // 10 trailing zeros
    const dm = makeDM(y, 29);
    const { epv, lowEpvWarning } = computeEPV(dm);
    expect(epv).toBeCloseTo(10 / 29, 12); // ≈ 0.3448
    expect(lowEpvWarning).toBe(true);
  });

  it("10 events / 290 non-events gives the same epv (symmetry of min)", () => {
    const y = new Float64Array(300);
    for (let i = 0; i < 10; i++) y[i] = 1; // 290 trailing zeros
    const dm = makeDM(y, 29);
    const { epv, lowEpvWarning } = computeEPV(dm);
    expect(epv).toBeCloseTo(10 / 29, 12);
    expect(lowEpvWarning).toBe(true);
  });

  it("well-powered model: 100/100 classes, 5 predictors → epv 20, no warning", () => {
    const y = new Float64Array(200);
    for (let i = 0; i < 100; i++) y[i] = 1;
    const { epv, lowEpvWarning } = computeEPV(makeDM(y, 5));
    expect(epv).toBeCloseTo(20, 12);
    expect(lowEpvWarning).toBe(false);
  });

  it("exactly at the threshold (epv = 10) does not warn", () => {
    const y = new Float64Array(200);
    for (let i = 0; i < 100; i++) y[i] = 1;
    const { epv, lowEpvWarning } = computeEPV(makeDM(y, 10));
    expect(epv).toBeCloseTo(10, 12);
    expect(lowEpvWarning).toBe(false); // warning is epv < 10, strictly
  });

  it("p_predictors = 0: epv = Infinity, warning false", () => {
    const y = Float64Array.from([1, 1, 1, 0]);
    const { epv, lowEpvWarning } = computeEPV(makeDM(y, 0));
    expect(epv).toBe(Infinity);
    expect(lowEpvWarning).toBe(false);
  });

  it("degenerate one-class outcome: epv = 0 with warning", () => {
    const y = Float64Array.from([1, 1, 1, 1]);
    const { epv, lowEpvWarning } = computeEPV(makeDM(y, 3));
    expect(epv).toBeCloseTo(0, 12);
    expect(lowEpvWarning).toBe(true);
  });
});
