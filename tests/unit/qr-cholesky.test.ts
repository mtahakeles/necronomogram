// Validates: model-engine Requirements 4.1, 4.7, 5.1
import { describe, expect, it } from "vitest";
import { householderQR, solveTriangular } from "../../src/engine/fit/qr.js";
import {
  cholesky,
  choleskyForwardBack,
} from "../../src/engine/fit/cholesky.js";

function mat(rows: number[][]): Float64Array[] {
  return rows.map((r) => Float64Array.from(r));
}

describe("householderQR", () => {
  it("recovers known beta exactly on a well-conditioned 6x3 design", () => {
    // 6x3 full-rank X, y = X * [2, -1, 0.5]
    const Xrows = [
      [1.0, 2.0, 0.5],
      [1.0, -1.0, 1.5],
      [1.0, 0.5, -2.0],
      [1.0, 3.0, 1.0],
      [1.0, -2.0, 0.0],
      [1.0, 1.5, -0.5],
    ];
    const X = mat(Xrows);
    const betaTrue = [2, -1, 0.5];
    const y = new Float64Array(
      Xrows.map((r) => r.reduce((s, v, j) => s + v * betaTrue[j]!, 0)),
    );

    const res = householderQR(X, y);
    expect(res).not.toBeNull();
    if (res === null || "code" in res) throw new Error("expected success");
    for (let j = 0; j < 3; j++) {
      expect(Math.abs(res.beta[j]! - betaTrue[j]!)).toBeLessThan(1e-10);
    }
  });

  it("returns RANK_DEFICIENT when a column is a linear combination of others", () => {
    // col3 = col1 + col2
    const Xrows = [
      [1.0, 2.0, 3.0],
      [1.0, -1.0, 0.0],
      [1.0, 0.5, 1.5],
      [1.0, 3.0, 4.0],
      [1.0, -2.0, -1.0],
      [1.0, 1.5, 2.5],
    ];
    const y = new Float64Array([1, 2, 3, 4, 5, 6]);
    const res = householderQR(mat(Xrows), y);
    expect(res).not.toBeNull();
    if (res === null || !("code" in res)) throw new Error("expected error");
    expect(res.kind).toBe("error");
    expect(res.code).toBe("RANK_DEFICIENT");
  });

  it("returns INSUFFICIENT_DATA when n <= p", () => {
    // 3 rows, 4 columns
    const Xrows = [
      [1, 2, 3, 4],
      [1, 5, 6, 7],
      [1, 8, 9, 10],
    ];
    const y = new Float64Array([1, 2, 3]);
    const res = householderQR(mat(Xrows), y);
    expect(res).not.toBeNull();
    if (res === null || !("code" in res)) throw new Error("expected error");
    expect(res.kind).toBe("error");
    expect(res.code).toBe("INSUFFICIENT_DATA");
  });
});

describe("solveTriangular", () => {
  it("back-substitutes an upper-triangular system exactly", () => {
    // R * x = rhs with known x = [1, -2, 3]
    const R = mat([
      [2, 1, -1],
      [0, 3, 2],
      [0, 0, 4],
    ]);
    const xTrue = [1, -2, 3];
    const rhs = new Float64Array(
      [0, 1, 2].map((i) =>
        [0, 1, 2].reduce((s, j) => s + R[i]![j]! * xTrue[j]!, 0),
      ),
    );
    const x = solveTriangular(R, rhs);
    for (let j = 0; j < 3; j++) {
      expect(Math.abs(x[j]! - xTrue[j]!)).toBeLessThan(1e-12);
    }
  });
});

describe("cholesky", () => {
  it("factors A = [[4,2],[2,3]] into lower-triangular L with L L^T = A", () => {
    const A = mat([
      [4, 2],
      [2, 3],
    ]);
    const L = cholesky(A);
    expect(L).not.toBeNull();
    if (L === null) throw new Error("expected factorization");
    // lower triangular: upper entries zero
    expect(L[0]![1]!).toBe(0);
    // L L^T = A within 1e-12
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2; j++) {
        const s = L[i]![0]! * L[j]![0]! + L[i]![1]! * L[j]![1]!;
        expect(Math.abs(s - A[i]![j]!)).toBeLessThan(1e-12);
      }
    }
    // solve A x = b with known solution
    const xTrue = [3, -1];
    const b = new Float64Array([
      A[0]![0]! * xTrue[0]! + A[0]![1]! * xTrue[1]!,
      A[1]![0]! * xTrue[0]! + A[1]![1]! * xTrue[1]!,
    ]);
    const x = choleskyForwardBack(L, b);
    for (let j = 0; j < 2; j++) {
      expect(Math.abs(x[j]! - xTrue[j]!)).toBeLessThan(1e-12);
    }
  });

  it("returns null for a non-PD (indefinite) matrix", () => {
    const A = mat([
      [1, 2],
      [2, 1],
    ]);
    expect(cholesky(A)).toBeNull();
  });

  it("factorizes a 4x4 SPD matrix and solves with tiny residual", () => {
    // A = M M^T + 4 I, guaranteed SPD
    const M = mat([
      [2, 1, 0, 3],
      [-1, 4, 2, 0],
      [0, 1, -3, 1],
      [5, 0, 2, 2],
    ]);
    const A: Float64Array[] = [];
    for (let i = 0; i < 4; i++) {
      const row = new Float64Array(4);
      for (let j = 0; j < 4; j++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += M[i]![k]! * M[j]![k]!;
        row[j] = s;
      }
      row[i] = row[i]! + 4;
      A.push(row);
    }
    const b = new Float64Array([1, 2, 3, 4]);
    const L = cholesky(A);
    expect(L).not.toBeNull();
    if (L === null) throw new Error("expected factorization");
    const x = choleskyForwardBack(L, b);
    // residual || A x - b ||_inf < 1e-10
    let maxRes = 0;
    for (let i = 0; i < 4; i++) {
      let s = 0;
      for (let j = 0; j < 4; j++) s += A[i]![j]! * x[j]!;
      maxRes = Math.max(maxRes, Math.abs(s - b[i]!));
    }
    expect(maxRes).toBeLessThan(1e-10);
  });
});
