// Shared stable link functions, kept in their own module so that
// logistic.ts and separation.ts can both import them without a cycle.

/**
 * Numerically stable logistic function expit(z) = 1/(1+e^(−z));
 * returns a probability in (0, 1) for every finite z. Requirement 5.6.
 */
export function expit(z: number): number {
  if (z >= 0) {
    return 1 / (1 + Math.exp(-z));
  }
  const e = Math.exp(z);
  return e / (1 + e);
}

/**
 * Logit function logit(p) = ln(p/(1−p)); p must lie strictly inside (0, 1).
 * Returns log-odds (dimensionless). Requirement 5.6.
 */
export function logit(p: number): number {
  return Math.log(p / (1 - p));
}
