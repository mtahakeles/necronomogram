import type { EngineError } from "../data/matrix.js";

// ------------------------------------------------------------------ helpers

/** Build an EngineError object with the given code and message. */
function engineError(code: EngineError["code"], message: string): EngineError {
  return { kind: "error", code, message };
}

// ------------------------------------------------------------------ public API

/**
 * Householder QR decomposition. Returns beta and R, or EngineError.
 * Never forms or inverts X^T X directly.
 * X is n×p row-major (Float64Array[]), y has length n, n must exceed p.
 * Requirements 4.1, 4.7
 */
export function householderQR(
  X: Float64Array[],
  y: Float64Array,
): { beta: Float64Array; R: Float64Array[] } | EngineError {
  const n = X.length;
  const p = n > 0 ? X[0]!.length : 0;

  // ---- Insufficient data guard (Requirement 4.7) ----
  if (n <= p || p === 0) {
    return engineError(
      "INSUFFICIENT_DATA",
      `Insufficient data: n=${n} rows but p=${p} parameters. Need n > p.`,
    );
  }

  // ---- Frobenius norm of the ORIGINAL X (computed before any modification) ----
  let froNormSq = 0;
  for (let i = 0; i < n; i++) {
    const xi = X[i]!;
    for (let j = 0; j < p; j++) {
      const v = xi[j]!;
      froNormSq += v * v;
    }
  }
  const froNorm = Math.sqrt(froNormSq);

  // ---- Work on copies so the caller's X and y are never mutated ----
  const W: Float64Array[] = Array.from({ length: n }, (_, i) =>
    Float64Array.from(X[i]!),
  );
  const qy = Float64Array.from(y);

  // ---- Householder reflections, one per column j = 0 … p-1 ----
  for (let j = 0; j < p; j++) {
    // 1. Extract the j-th column at and below the diagonal.
    const m = n - j; // length of the sub-column
    const col = new Float64Array(m);
    for (let i = j; i < n; i++) col[i - j] = W[i]![j]!;

    // 2. Build the Householder vector v and scalar beta_h.
    const x0 = col[0]!;
    const sign = x0 >= 0 ? 1 : -1;
    let normSq = 0;
    for (let k = 0; k < m; k++) normSq += col[k]! * col[k]!;
    const norm = Math.sqrt(normSq);

    const v = new Float64Array(m);
    v[0] = x0 + sign * norm;
    for (let k = 1; k < m; k++) v[k] = col[k]!;

    let vtv = 0;
    for (let k = 0; k < m; k++) vtv += v[k]! * v[k]!;
    const betaH = vtv > 0 ? 2 / vtv : 0;
    if (betaH === 0) continue; // column already zeroed below the diagonal

    // 3a. Apply H = I - beta_h * v * v^T to columns j … p-1 of the working matrix.
    for (let c = j; c < p; c++) {
      // w = v^T * column c (over rows j … n-1)
      let dot = 0;
      for (let k = 0; k < m; k++) dot += v[k]! * W[j + k]![c]!;
      const scale = betaH * dot;
      if (scale !== 0) {
        for (let k = 0; k < m; k++) {
          const row = W[j + k]!;
          row[c] = row[c]! - scale * v[k]!;
        }
      }
    }

    // 3b. Apply the same reflector to y (accumulates Q^T y).
    let dotY = 0;
    for (let k = 0; k < m; k++) dotY += v[k]! * qy[j + k]!;
    const scaleY = betaH * dotY;
    if (scaleY !== 0) {
      for (let k = 0; k < m; k++) {
        const idx = j + k;
        qy[idx] = qy[idx]! - scaleY * v[k]!;
      }
    }
  }

  // 4. Extract R: the top p×p upper-triangular block of the working matrix.
  const R: Float64Array[] = Array.from({ length: p }, (_, i) =>
    Float64Array.from(W[i]!),
  );

  // ---- Rank-deficiency detection (Requirement 4.7) ----
  const tol = 1e-10 * froNorm;
  for (let j = 0; j < p; j++) {
    if (Math.abs(R[j]![j]!) < tol) {
      return engineError(
        "RANK_DEFICIENT",
        `Design matrix is rank-deficient (column ${j} is linearly dependent).`,
      );
    }
  }

  // ---- Back-solve R * beta = Q^T y ----
  const beta = solveTriangular(R, qy.slice(0, p));

  return { beta, R };
}

/**
 * Back-substitution solver for the upper-triangular system R * x = rhs.
 * R is p×p row-major upper triangular; rhs has length p.
 */
export function solveTriangular(
  R: Float64Array[],
  rhs: Float64Array,
): Float64Array {
  const p = R.length;
  const x = new Float64Array(p);
  for (let i = p - 1; i >= 0; i--) {
    let sum = rhs[i]!;
    for (let j = i + 1; j < p; j++) sum -= R[i]![j]! * x[j]!;
    x[i] = sum / R[i]![i]!;
  }
  return x;
}
