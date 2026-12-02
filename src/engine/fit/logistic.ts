import type { DesignMatrix, EngineError } from "../data/matrix.js";
import { cholesky, choleskyForwardBack } from "./cholesky.js";
import type { CoefficientEstimate } from "./ols.js";
import { expit, logit } from "./numeric.js";
import { checkSeparation } from "./separation.js";
import { computeAUC, computeBrier, computeEPV, computeCV_Logistic } from "./metrics.js";

// Backward-compat re-exports (expit/logit moved to numeric.ts in task 7.2 so
// that logistic.ts and separation.ts share them without an import cycle).
export { expit, logit };

// ------------------------------------------------------------------ exported types

/**
 * Logistic quality metrics. Every in-sample (apparent) number is computed
 * from the data and the fit — never hard-coded (Req 6.5, 6.6).
 */
export interface LogisticMetrics {
  /** Apparent (in-sample) AUC via Mann–Whitney on fitted probabilities. */
  apparentAUC: number;
  /** 5-fold cross-validated AUC; null when fewer than 3 folds succeed. */
  cvAUC: number | null;
  /** Number of CV folds that produced a usable AUC (0–5). */
  cvFoldsUsed: number;
  /** Apparent (in-sample) Brier score: mean of (p − y)². */
  apparentBrier: number;
  /** Events per variable: min(n1, n0) / p_predictors (smaller class, Peduzzi 1996). */
  epv: number;
  /** True when EPV < 10 — the model may be overfitted / unstable. */
  lowEpvWarning: boolean;
}

/** Full logistic fit result; coefficients index 0 is the intercept. */
export interface LogisticResult {
  kind: "logistic";
  /** Coefficient estimates with standard errors (index 0 = intercept). */
  coefficients: CoefficientEstimate[];
  /** Quality metrics: apparent AUC/Brier, EPV, 5-fold stratified cvAUC. */
  metrics: LogisticMetrics;
  separationFlag: boolean;
  separationMessage?: string;
  /** When separationFlag is true, downstream nomogram drawing must be skipped. */
  safeForNomogram: boolean;
  /** Rows dropped by complete-case analysis before fitting. */
  droppedRows: number;
  /** The raw outcome value mapped to 1 by the design matrix builder. */
  positiveClass: string;
  /** Seed used for CV; stored so the certificate can reproduce folds. */
  cvSeed: number;
}

// ------------------------------------------------------------------ stable link functions (moved to numeric.ts in task 7.2)

// ------------------------------------------------------------------ helpers

/** Build an EngineError object with the given code and message. */
function engineError(code: EngineError["code"], message: string): EngineError {
  return { kind: "error", code, message };
}

/** True when every entry of the vector is a finite number. */
function allFinite(v: Float64Array): boolean {
  for (let i = 0; i < v.length; i++) {
    if (!Number.isFinite(v[i]!)) return false;
  }
  return true;
}

/** Column names for the coefficient list, matching OLS conventions. */
function coefName(
  dm: DesignMatrix,
  j: number,
): string {
  const c = dm.columns[j];
  if (c === undefined) return `x${j}`;
  return c.name + (c.level !== undefined ? `=${c.level}` : "");
}

// ------------------------------------------------------------------ public API

/**
 * Fit binary logistic regression by IRLS / Newton–Raphson: up to 50 steps of
 * β ← β + (XᵀWX)⁻¹Xᵀ(y−μ) solved via Cholesky, with standard errors from
 * (XᵀWX)⁻¹ at convergence, apparent AUC/Brier/EPV. No CV — the CV wrapper
 * (fitLogistic below) calls this pure core on each training fold.
 * Returns LogisticResult (cvAUC null, cvFoldsUsed 0, cvSeed 0) or EngineError.
 * Requirements 5.1, 5.2, 5.3, 5.5, 5.6, 5.8, 5.9
 */
function fitLogisticCore(dm: DesignMatrix): LogisticResult | EngineError {
  const X = dm.X;
  const y = dm.y;
  const n = X.length;
  const p = n > 0 ? X[0]!.length : 0;

  // ---- 1. Sanity guards ----
  if (n === 0 || p === 0) {
    return engineError(
      "INSUFFICIENT_DATA",
      "Insufficient data: the design matrix is empty.",
    );
  }
  if (n <= p) {
    return engineError(
      "INSUFFICIENT_DATA",
      `Insufficient data: n=${n} rows but p=${p} parameters. Need n > p.`,
    );
  }
  let n1 = 0;
  for (let i = 0; i < n; i++) {
    const yi = y[i]!;
    if (yi !== 0 && yi !== 1) {
      return engineError(
        "BAD_OUTCOME",
        `Outcome vector contains a non-binary value (${yi}) at row ${i}.`,
      );
    }
    if (yi === 1) n1++;
  }
  const n0 = n - n1;
  if (n1 === 0 || n0 === 0) {
    // A one-class outcome makes every quality metric (AUC, Brier vs chance,
    // EPV) undefined; refuse rather than emit NaN. Honest-numbers principle.
    return engineError(
      "BAD_OUTCOME",
      `Outcome has only one class (n1=${n1}, n0=${n0}); logistic metrics are undefined.`,
    );
  }

  // ---- 2. IRLS loop ----
  const beta = new Float64Array(p); // start at β = 0
  let mu = new Float64Array(n);
  let separationFlag = false;
  let separationMessage: string | undefined;
  const SEPARATION_MSG =
    "complete or quasi-complete separation: estimates are unreliable";
  let converged = false;
  let lastDeviance = Infinity;
  let lastL: Float64Array[] | null = null; // Cholesky factor of final XᵀWX

  for (let iter = 0; iter < 50; iter++) {
    // μ = expit(Xβ)
    for (let i = 0; i < n; i++) {
      let lp = 0;
      const xi = X[i]!;
      for (let j = 0; j < p; j++) lp += xi[j]! * beta[j]!;
      mu[i] = expit(lp);
    }

    // A = XᵀWX (p×p symmetric), g = Xᵀ(y − μ)
    const A: Float64Array[] = Array.from({ length: p }, () => new Float64Array(p));
    const g = new Float64Array(p);
    for (let i = 0; i < n; i++) {
      const xi = X[i]!;
      const w = mu[i]! * (1 - mu[i]!);
      const r = y[i]! - mu[i]!;
        for (let a = 0; a < p; a++) {
          g[a] = (g[a] ?? 0) + xi[a]! * r;
          const Ai = A[a]!;
          const xa = xi[a]!;
          for (let b = a; b < p; b++) {
            Ai[b] = (Ai[b] ?? 0) + xa * w * xi[b]!;
          }
        }
    }
    // symmetrize (only upper triangle filled above)
    for (let a = 0; a < p; a++) {
      for (let b = 0; b < a; b++) {
        A[a]![b] = A[b]![a]!;
      }
    }

    const L = cholesky(A);
    if (L === null) {
      // Non-PD information matrix: near-separation. Stop iterating with the
      // current (finite) β; never propagate NaN. Design Error Handling.
      separationFlag = true;
      separationMessage = SEPARATION_MSG;
      break;
    }
    lastL = L;

    const delta = choleskyForwardBack(L, g); // solves A Δβ = g
    if (!allFinite(delta)) {
      return engineError(
        "NOT_CONVERGED",
        "IRLS step produced a non-finite coefficient update.",
      );
    }
    for (let j = 0; j < p; j++) beta[j] = beta[j]! + delta[j]!;

    if (!allFinite(beta)) {
      return engineError(
        "NOT_CONVERGED",
        "Logistic regression produced non-finite coefficients.",
      );
    }

    // Deviance with guarded log arguments. NOTE: the clamp must use an
    // epsilon that is representable next to 1 in double precision — a clamp
    // of 1 - 1e-300 rounds to exactly 1, making 1 - m = 0 and (1-y)·log(0)
    // = NaN once fitted probabilities hit 1 (separated data).
    const DEV_EPS = 1e-12;
    let deviance = 0;
    for (let i = 0; i < n; i++) {
      const m = Math.min(Math.max(mu[i]!, DEV_EPS), 1 - DEV_EPS);
      deviance -= y[i]! * Math.log(m) + (1 - y[i]!) * Math.log(1 - m);
    }
    deviance *= 2;
    if (!Number.isFinite(deviance)) {
      return engineError(
        "NOT_CONVERGED",
        "Logistic regression could not converge: deviance became non-finite during iteration.",
      );
    }

    let maxDelta = 0;
    for (let j = 0; j < p; j++) {
      maxDelta = Math.max(maxDelta, Math.abs(delta[j]!));
    }
    if (maxDelta < 1e-8 || Math.abs((deviance - lastDeviance) / deviance) < 1e-10) {
      lastDeviance = deviance;
      converged = true;
      break;
    }
    lastDeviance = deviance;
  }

  if (!converged && !separationFlag) {
    return engineError(
      "NOT_CONVERGED",
      "Logistic regression did not converge after 50 iterations.",
    );
  }

  // ---- 3. Refit μ and A at the returned β (needed for SEs and separation) ----
  mu = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let lp = 0;
    const xi = X[i]!;
    for (let j = 0; j < p; j++) lp += xi[j]! * beta[j]!;
    mu[i] = expit(lp);
  }
  const A: Float64Array[] = Array.from({ length: p }, () => new Float64Array(p));
  for (let i = 0; i < n; i++) {
    const xi = X[i]!;
    const w = mu[i]! * (1 - mu[i]!);
    for (let a = 0; a < p; a++) {
      const Ai = A[a]!;
      const xa = xi[a]!;
      for (let b = a; b < p; b++) {
        Ai[b] = (Ai[b] ?? 0) + xa * w * xi[b]!;
      }
    }
  }
  for (let a = 0; a < p; a++) {
    for (let b = 0; b < a; b++) {
      A[a]![b] = A[b]![a]!;
    }
  }
  if (lastL === null) {
    const L2 = cholesky(A);
    if (L2 === null) {
      separationFlag = true;
      separationMessage = SEPARATION_MSG;
      lastL = null;
    } else {
      lastL = L2;
    }
  }

  // ---- 4. Standard errors: diag((XᵀWX)⁻¹) via Cholesky solves A z = e_j ----
  const se = new Float64Array(p);
  if (lastL !== null) {
    for (let j = 0; j < p; j++) {
      const e = new Float64Array(p);
      e[j] = 1;
      const z = choleskyForwardBack(lastL, e);
      const d = z[j]!; // (A⁻¹)[j][j]
      se[j] = d >= 0 ? Math.sqrt(d) : NaN;
    }
  } else {
    // No PD information matrix (separation): SEs are not meaningful.
    for (let j = 0; j < p; j++) se[j] = NaN;
  }

  // ---- 5. Post-convergence separation check (task 7.2, fit/separation.ts) ----
  if (!separationFlag) {
    const sep = checkSeparation(beta, X);
    if (sep.flag) {
      separationFlag = true;
      separationMessage = sep.message ?? SEPARATION_MSG;
    }
  }

  // ---- 6. Assemble coefficient list (guard: never return NaN estimates) ----
  const coefficients: CoefficientEstimate[] = [];
  for (let j = 0; j < p; j++) {
    const est = beta[j]!;
    if (!Number.isFinite(est)) {
      return engineError(
        "NOT_CONVERGED",
        `Logistic coefficient ${j} is non-finite.`,
      );
    }
    coefficients.push({
      name: coefName(dm, j),
      estimate: est,
      se: Number.isFinite(se[j]!) ? se[j]! : NaN,
    });
  }

  // ---- 7. Quality metrics (task 8.1; CV follows in task 8.2) ----
  const apparentAUC = computeAUC(mu, y);
  const apparentBrier = computeBrier(mu, y);
  const { epv, lowEpvWarning } = computeEPV(dm);
  if (
    !Number.isFinite(apparentAUC) ||
    !Number.isFinite(apparentBrier)
  ) {
    return engineError(
      "NOT_CONVERGED",
      "Logistic apparent metrics (AUC/Brier) are non-finite.",
    );
  }

  // NOTE: positiveClass comes from the design matrix builder, which records
  // the RAW outcome value mapped to 1 (binaryValues[1], Req 3.5). Hand-built
  // matrices that omit it fall back to the numeric convention "1".

  return {
    kind: "logistic",
    coefficients,
    metrics: {
      apparentAUC,
      // No CV in the core — the public fitLogistic wrapper adds it (task 8.2).
      cvAUC: null,
      cvFoldsUsed: 0,
      apparentBrier,
      epv,
      lowEpvWarning,
    },
    separationFlag,
    separationMessage: separationFlag ? (separationMessage ?? SEPARATION_MSG) : undefined,
    safeForNomogram: !separationFlag,
    droppedRows: dm.droppedRows,
    positiveClass: dm.positiveClass ?? "1",
    cvSeed: 0,
  };
}

// ------------------------------------------------------------------ public API (fit + CV)

/**
 * Fit binary logistic regression on a design matrix and attach a seeded,
 * stratified 5-fold cross-validated AUC (statistics.md §2). The pure IRLS
 * core (fitLogisticCore, above) is refit on each training fold; folds that
 * fail or separate are skipped; fewer than 3 usable folds give cvAUC = null.
 * Requirements 5.1–5.9, 6.2, 7.5
 */
export function fitLogistic(
  dm: DesignMatrix,
  seed: number,
): LogisticResult | EngineError {
  const core = fitLogisticCore(dm);
  if (core.kind === "error") return core;

  const { cvAUC, cvFoldsUsed } = computeCV_Logistic(dm, seed, fitLogisticCore);

  return {
    ...core,
    metrics: { ...core.metrics, cvAUC, cvFoldsUsed },
    cvSeed: seed,
  };
}
