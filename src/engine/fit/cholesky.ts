/**
 * Cholesky-Banachiewicz decomposition of symmetric positive-definite A;
 * returns lower-triangular L with A = L L^T, or null when A is not PD.
 * Callers treat null as near-separation and bail gracefully (no NaN propagation).
 */
export function cholesky(A: Float64Array[]): Float64Array[] | null {
  const p = A.length;
  if (p === 0) return [];
  const L: Float64Array[] = [];
  for (let i = 0; i < p; i++) {
    L.push(new Float64Array(p));
    const Li = L[i]!;
    const Ai = A[i]!;
    if (Ai.length !== p) return null; // not a square matrix
    for (let j = 0; j <= i; j++) {
      const Lj = L[j]!;
      let sum = Ai[j]!;
      for (let k = 0; k < j; k++) {
        sum -= Li[k]! * Lj[k]!;
      }
      if (i === j) {
        if (!(sum > 0)) return null; // not positive definite (or NaN)
        Li[j] = Math.sqrt(sum);
      } else {
        Li[j] = sum / Lj[j]!;
      }
    }
  }
  return L;
}

/**
 * Solves A x = b where A = L L^T (L from cholesky) via forward then back
 * substitution; assumes L comes from a successful cholesky(A).
 */
export function choleskyForwardBack(L: Float64Array[], b: Float64Array): Float64Array {
  const p = L.length;
  const z = new Float64Array(p);
  // Forward: L z = b
  for (let i = 0; i < p; i++) {
    const Li = L[i]!;
    let s = b[i]!;
    for (let j = 0; j < i; j++) {
      s -= Li[j]! * z[j]!;
    }
    z[i] = s / Li[i]!;
  }
  // Back: L^T x = z
  const x = new Float64Array(p);
  for (let i = p - 1; i >= 0; i--) {
    let s = z[i]!;
    for (let j = i + 1; j < p; j++) {
      s -= L[j]![i]! * x[j]!;
    }
    x[i] = s / L[i]![i]!;
  }
  return x;
}
