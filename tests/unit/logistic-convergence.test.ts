// Validates: model-engine Requirements 5.3, 5.4, 5.9

import { describe, expect, it } from "vitest";
import type { DesignMatrix } from "../../src/engine/data/matrix";
import { fitLogistic } from "../../src/engine/fit/logistic";
import { expit } from "../../src/engine/fit/numeric";
import { mulberry32 } from "../../src/engine/random";

/** Build a 2-column design matrix (intercept + x) by hand. */
function makeDm(x: number[], y: number[]): DesignMatrix {
  const X = x.map((v) => Float64Array.from([1, v]));
  return {
    X,
    y: Float64Array.from(y),
    droppedRows: 0,
    columns: [{ name: "Intercept" }, { name: "x" }],
  };
}

describe("fitLogistic — convergence on well-behaved data (Req 5.3)", () => {
  it("recovers the true coefficients from n=100 Bernoulli rows", () => {
    // Deterministic x spread over [-2, 2]; y from a seeded pattern.
    const n = 100;
    const rand = mulberry32(123);
    const x: number[] = [];
    const y: number[] = [];
    let ones = 0;
    for (let i = 0; i < n; i++) {
      const xi = -2 + (4 * i) / (n - 1);
      const p = expit(-1 + 2 * xi); // true model: b0 = -1, b1 = 2
      x.push(xi);
      const yi = rand() < p ? 1 : 0;
      y.push(yi);
      ones += yi;
    }
    // Both classes present (guard for the fit to be meaningful).
    expect(ones).toBeGreaterThan(10);
    expect(ones).toBeLessThan(n - 10);

    const result = fitLogistic(makeDm(x, y), 42);

    expect(result.kind).toBe("logistic");
    if (result.kind !== "logistic") return;

    for (const c of result.coefficients) {
      expect(Number.isFinite(c.estimate)).toBe(true);
    }
    const b0 = result.coefficients[0]!.estimate;
    const b1 = result.coefficients[1]!.estimate;
    expect(Math.abs(b1 - 2)).toBeLessThan(0.5);
    expect(Math.abs(b0 - -1)).toBeLessThan(0.7);
    expect(result.separationFlag).toBe(false);
    expect(result.safeForNomogram).toBe(true);
    expect(result.droppedRows).toBe(0);
  });
});

describe("fitLogistic — non-converging / separated data (Req 5.3, 5.4)", () => {
  it("perfectly separated data yields the separation flag, not a crash or NaN", () => {
    // y = 1 iff x > 0, with a large gap: the classic separation case.
    const x: number[] = [];
    const y: number[] = [];
    for (let i = 0; i < 20; i++) {
      x.push(-10 - (i % 5)); // y = 0 side
      y.push(0);
      x.push(10 + (i % 5)); // y = 1 side
      y.push(1);
    }

    const result = fitLogistic(makeDm(x, y), 42);

    if (result.kind === "error") {
      // Documented outcome A: IRLS gave up with a clear error.
      expect(result.code).toBe("NOT_CONVERGED");
      expect(result.message).toMatch(/converge/i);
    } else {
      // Documented outcome B: flagged as separation, never silent.
      expect(result.separationFlag).toBe(true);
      expect(result.safeForNomogram).toBe(false);
      for (const c of result.coefficients) {
        expect(Number.isFinite(c.estimate)).toBe(true);
      }
    }
  });

  it("large-scale separated data yields the flag or a clear error", () => {
    // Same separation but with extreme predictor scale (x = ±1e6).
    const x: number[] = [];
    const y: number[] = [];
    for (let i = 0; i < 30; i++) {
      x.push(-1e6);
      y.push(0);
      x.push(1e6);
      y.push(1);
    }

    const result = fitLogistic(makeDm(x, y), 7);

    if (result.kind === "error") {
      expect(result.code).toBe("NOT_CONVERGED");
    } else {
      expect(result.separationFlag).toBe(true);
      expect(result.safeForNomogram).toBe(false);
      for (const c of result.coefficients) {
        expect(Number.isFinite(c.estimate)).toBe(true);
      }
    }
  });
});

describe("fitLogistic — BAD_OUTCOME guard (Req 5.9)", () => {
  it("returns a BAD_OUTCOME error when y contains 0.5", () => {
    const x = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0];
    const y = [0, 1, 0.5, 1, 0, 1, 0, 1, 0, 1]; // row 2 is not binary

    const result = fitLogistic(makeDm(x, y), 42);

    expect(result.kind).toBe("error");
    if (result.kind === "error") {
      expect(result.code).toBe("BAD_OUTCOME");
      expect(result.message).toMatch(/non-binary|0\.5/i);
    }
  });
});
