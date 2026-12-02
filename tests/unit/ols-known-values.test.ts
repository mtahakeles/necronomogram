// Validates: model-engine Requirements 4.2, 4.3, 4.7
import { describe, expect, it } from "vitest";
import { fitOLS } from "../../src/engine/fit/ols.js";
import type { DesignMatrix, EngineError } from "../../src/engine/data/matrix.js";

// ------------------------------------------------------------------ helpers

/** Build a DesignMatrix directly from raw column values (intercept added). */
function makeMatrix(
  predictors: Array<{ name: string; values: number[] }>,
  y: number[],
): DesignMatrix {
  const n = y.length;
  const p = predictors.length + 1;
  const X: Float64Array[] = Array.from({ length: n }, () => new Float64Array(p));
  for (let i = 0; i < n; i++) {
    const xi = X[i]!;
    xi[0] = 1.0;
    for (let j = 0; j < predictors.length; j++) {
      xi[j + 1] = predictors[j]!.values[i]!;
    }
  }
  const columns = [
    { name: "Intercept" },
    ...predictors.map((pCol) => ({ name: pCol.name })),
  ];
  return { X, y: Float64Array.from(y), droppedRows: 0, columns };
}

/** Narrow a fitOLS result to its EngineError branch. */
function asError(r: ReturnType<typeof fitOLS>): EngineError {
  expect(r).toHaveProperty("kind", "error");
  return r as EngineError;
}

// ------------------------------------------------------------------ 1. known values

describe("OLS on an analytically known orthogonal design (n = 10)", () => {
  // x1 = 1..10 centred (mean 0), x2 = ±1 alternating.
  // The noise pattern e below is orthogonal to all three columns, so the
  // coefficients are recovered exactly and residuals = e exactly:
  //   beta0 = 3, beta1 = 2, beta2 = 1, RSS = sum(e^2) = 8 * 0.01 = 0.08,
  //   sigma^2 = RSS / (n - p) = 0.08 / 7.
  // X^T X = [[10, 0, 0], [0, 82.5, -5], [0, -5, 10]] (sum x1c*x2 = -5), so
  //   (X^T X)^-1 diag = [1/10, 10/800, 82.5/800].
  // TSS = 4*82.5 + 10 + 0.08 + 2*2*(x1c.x2 = -5) = 320.08.
  const n = 10;
  const x1 = Array.from({ length: n }, (_, i) => i + 1 - 5.5); // centred
  const x2 = Array.from({ length: n }, (_, i) => (i % 2 === 0 ? 1 : -1));
  const noise = 0.1;
  const e = [1, 1, -1, -1, 0, 0, -1, -1, 1, 1].map((v) => noise * v);
  // e is symmetric (Σ e·x1c = 0), sums to 0 (Σ e = 0) and Σ e·x2 = 0.
  const y = x1.map((v, i) => 3 + 2 * v + 1 * x2[i]! + e[i]!);

  const dm = makeMatrix(
    [
      { name: "x1", values: x1 },
      { name: "x2", values: x2 },
    ],
    y,
  );

  const fit = fitOLS(dm, 12345);
  expect(fit).toHaveProperty("kind", "ols");

  const rss = 0.08; // 8 non-zero noise entries of magnitude 0.1
  const sigma2 = rss / (n - 3); // n - p = 7
  const tss = 4 * 82.5 + 10 + 0.08 - 20; // 320.08 (x1c.x2 cross term = -20)
  const r2 = 1 - rss / tss;
  const adjR2 = 1 - ((1 - r2) * (n - 1)) / (n - 3);

  it("recovers the exact coefficients (Req 4.2)", () => {
    if (fit.kind !== "ols") throw new Error("unreachable");
    expect(fit.coefficients[0]!.estimate).toBeCloseTo(3, 10);
    expect(fit.coefficients[1]!.estimate).toBeCloseTo(2, 10);
    expect(fit.coefficients[2]!.estimate).toBeCloseTo(1, 10);
  });

  it("computes analytic standard errors (Req 4.2)", () => {
    if (fit.kind !== "ols") throw new Error("unreachable");
    const se0 = Math.sqrt(sigma2 / 10);
    const se1 = Math.sqrt((sigma2 * 10) / 800);
    const se2 = Math.sqrt((sigma2 * 82.5) / 800);
    expect(fit.coefficients[0]!.se).toBeCloseTo(se0, 10);
    expect(fit.coefficients[1]!.se).toBeCloseTo(se1, 10);
    expect(fit.coefficients[2]!.se).toBeCloseTo(se2, 10);
    for (const c of fit.coefficients) {
      expect(Number.isFinite(c.se)).toBe(true);
      expect(c.se).toBeGreaterThan(0);
      expect(Math.abs(c.estimate / c.se)).toBeGreaterThan(5); // large t-ratio
    }
  });

  it("computes analytic apparent R2, adjusted R2 and RMSE (Req 4.3)", () => {
    if (fit.kind !== "ols") throw new Error("unreachable");
    expect(fit.metrics.apparentR2).toBeCloseTo(r2, 10);
    expect(fit.metrics.apparentAdjR2).toBeCloseTo(adjR2, 10);
    expect(fit.metrics.apparentRMSE).toBeCloseTo(Math.sqrt(rss / n), 10);
  });
});

// ------------------------------------------------------------------ 2. rank deficient

describe("OLS rank-deficient design matrix (Req 4.7)", () => {
  it("returns RANK_DEFICIENT when a column is duplicated", () => {
    const x1 = [1, 2, 3, 4, 5, 6, 7, 8];
    const y = [2, 4, 5, 7, 8, 9, 11, 13];
    const dm = makeMatrix(
      [
        { name: "x1", values: x1 },
        { name: "x1copy", values: [...x1] }, // exactly collinear
      ],
      y,
    );
    const err = asError(fitOLS(dm, 42));
    expect(err.code).toBe("RANK_DEFICIENT");
  });
});

// ------------------------------------------------------------------ 3. n <= p

describe("OLS with n <= p (Req 4.7)", () => {
  it("returns INSUFFICIENT_DATA when rows do not exceed parameters", () => {
    // p = 3 (intercept + 2 predictors), n = 3.
    const dm = makeMatrix(
      [
        { name: "x1", values: [1, 2, 3] },
        { name: "x2", values: [4, 5, 6] },
      ],
      [1, 2, 3],
    );
    const err = asError(fitOLS(dm, 42));
    expect(err.code).toBe("INSUFFICIENT_DATA");
  });

  it("returns INSUFFICIENT_DATA for n < p", () => {
    const dm = makeMatrix(
      [
        { name: "x1", values: [1, 2] },
        { name: "x2", values: [3, 4] },
      ],
      [1, 2],
    );
    const err = asError(fitOLS(dm, 42));
    expect(err.code).toBe("INSUFFICIENT_DATA");
  });
});

// ------------------------------------------------------------------ 4. CV sanity

describe("5-fold CV sanity (n = 60, fixed seed) (Req 4.3)", () => {
  const n = 60;
  const x1 = Array.from({ length: n }, (_, i) => (i % 12) - 6);
  const x2 = Array.from({ length: n }, (_, i) => ((i * 7) % 11) - 5);
  // deterministic pseudo-noise in [-1, 1], fixed
  const eps = Array.from({ length: n }, (_, i) =>
    Math.sin(i * 2.399963) * 0.5,
  );
  const y = x1.map((v, i) => 1 + 2 * v + 1.5 * x2[i]! + eps[i]!);
  const dm = makeMatrix(
    [
      { name: "x1", values: x1 },
      { name: "x2", values: x2 },
    ],
    y,
  );

  it("cvRMSE is null or finite positive; cvFoldsUsed in [0, 5]", () => {
    const fit = fitOLS(dm, 9876);
    if (fit.kind !== "ols") throw new Error("expected ols result");
    const { cvRMSE, cvFoldsUsed } = fit.metrics;
    if (cvRMSE !== null) {
      expect(Number.isFinite(cvRMSE)).toBe(true);
      expect(cvRMSE).toBeGreaterThan(0);
    }
    expect(cvFoldsUsed).toBeGreaterThanOrEqual(0);
    expect(cvFoldsUsed).toBeLessThanOrEqual(5);
  });

  it("is deterministic under the same seed", () => {
    const a = fitOLS(dm, 9876);
    const b = fitOLS(dm, 9876);
    if (a.kind !== "ols" || b.kind !== "ols") throw new Error("expected ols");
    expect(a.metrics.cvRMSE).toBe(b.metrics.cvRMSE);
    expect(a.metrics.cvFoldsUsed).toBe(b.metrics.cvFoldsUsed);
    expect(a.cvSeed).toBe(b.cvSeed);
  });
});
