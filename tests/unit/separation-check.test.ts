// Validates: model-engine Requirements 5.4, 5.9

import { describe, expect, it } from "vitest";
import { checkSeparation } from "../../src/engine/fit/separation";
import { fitLogistic } from "../../src/engine/fit/logistic";
import type { DesignMatrix } from "../../src/engine/data/matrix";

/** Build X rows [1, x] as Float64Array[]. */
function rowsX(x: number[]): Float64Array[] {
  return x.map((v) => Float64Array.from([1, v]));
}

describe("checkSeparation — standardized coefficient rule (Req 5.4)", () => {
  it("flags |b_j * sd_j| > 50", () => {
    // Column 1 has sd = 1 (values ±1); beta[1] = 100 → 100 > 50.
    const beta = Float64Array.from([0, 100]);
    const x: number[] = [];
    for (let i = 0; i < 10; i++) x.push(i % 2 === 0 ? -1 : 1);

    const res = checkSeparation(beta, rowsX(x));

    expect(res.flag).toBe(true);
    expect(res.message).toContain("separation");
  });
});

describe("checkSeparation — extreme fitted μ rule (Req 5.4)", () => {
  it("flags when > 5% of rows have μ pinned at 0/1", () => {
    // Intercept 700 gives |LP| ≈ 700 for every row (well beyond the ~23
    // needed for μ within 1e-10 of 1), while the standardized slope
    // 0.001 * 1 stays far below the 50 threshold — so rule (b) fires.
    const beta = Float64Array.from([700, 0.001]);
    const x: number[] = [];
    for (let i = 0; i < 20; i++) x.push(i % 2 === 0 ? -1 : 1);

    const res = checkSeparation(beta, rowsX(x));

    expect(res.flag).toBe(true);
    expect(res.message).toContain("separation");
  });
});

describe("checkSeparation — normal case (Req 5.4)", () => {
  it("does not flag moderate coefficients and fitted probabilities", () => {
    const beta = Float64Array.from([0.5, -1.2]);
    const x: number[] = [];
    for (let i = 0; i < 50; i++) x.push(-2 + (4 * i) / 49);

    const res = checkSeparation(beta, rowsX(x));

    expect(res.flag).toBe(false);
    expect(res.message).toBeUndefined();
  });
});

describe("fitLogistic — safeForNomogram false when separated (Req 5.4, 5.9)", () => {
  it("a separated fit is flagged and marked unsafe for nomogram drawing", () => {
    // y = 1 iff x > 0 with a wide gap: separation is certain.
    const x: number[] = [];
    const y: number[] = [];
    for (let i = 0; i < 25; i++) {
      x.push(-12);
      y.push(0);
      x.push(12);
      y.push(1);
    }
    const dm: DesignMatrix = {
      X: rowsX(x),
      y: Float64Array.from(y),
      droppedRows: 0,
      columns: [{ name: "Intercept" }, { name: "x" }],
    };

    const result = fitLogistic(dm, 42);

    // Either the engine bails with a clear error, or it returns a flagged,
    // nomogram-unsafe result — never a silent clean fit.
    if (result.kind === "error") {
      expect(result.code).toBe("NOT_CONVERGED");
    } else {
      expect(result.separationFlag).toBe(true);
      expect(result.safeForNomogram).toBe(false);
      expect(result.separationMessage).toContain("separation");
    }
  });
});
