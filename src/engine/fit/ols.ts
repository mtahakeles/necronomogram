import type { DesignMatrix, EngineError } from "../data/matrix.js";
import { householderQR } from "./qr.js";
import { computeCV_OLS } from "./metrics.js";

// ------------------------------------------------------------------ exported types

/** A single regression coefficient with its standard error (dimensionless). */
export interface CoefficientEstimate {
  name: string;
  estimate: number;
  se: number;
}

/**
 * OLS quality metrics. All in-sample (apparent) keys contain the word "apparent".
 * `cvRMSE` is null when fewer than 3 CV folds succeed (key design decision —
 * design.md §CV fold failures), even though earlier interface sketches used
 * `number`; the null-union is authoritative.
 */
export interface OlsMetrics {
  apparentR2: number;
  apparentAdjR2: number;
  apparentRMSE: number;
  /** 5-fold cross-validated RMSE in outcome units; null when < 3 folds succeed. */
  cvRMSE: number | null;
  /** Number of CV folds that produced a usable prediction (0–5). */
  cvFoldsUsed: number;
}

/** Full OLS fit result; coefficients index 0 is the intercept. */
export interface OlsResult {
  kind: "ols";
  coefficients: CoefficientEstimate[];
  metrics: OlsMetrics;
  droppedRows: number;
  /** Seed used for the CV shuffle; stored so the certificate can reproduce folds. */
  cvSeed: number;
}

// ------------------------------------------------------------------ helpers

/** Build an EngineError object with the given code and message. */
function engineError(
  code: EngineError["code"],
  message: string,
): EngineError {
  return { kind: "error", code, message };
}

/** Type guard: narrows the householderQR union to its EngineError branch. */
function isEngineError(
  v: EngineError | { beta: Float64Array; R: Float64Array[] },
): v is EngineError {
  return (v as EngineError).kind === "error";
}

/** True when every entry of the vector is a finite number. */
function allFinite(v: Float64Array): boolean {
  for (let i = 0; i < v.length; i++) {
    if (!Number.isFinite(v[i]!)) return false;
  }
  return true;
}

/**
 * Diagonal of (XᵀX)⁻¹ recovered from R without ever forming or inverting XᵀX:
 * Diagonal of (XᵀX)⁻¹ recovered from R without ever forming or inverting XᵀX:
 * (XᵀX)⁻¹ = R⁻¹R⁻ᵀ, so (XᵀX)⁻¹[j][j] = Σ_m z[m]² where Rᵀ·z = e_j (z = row j of R⁻¹).
 * Returns a length-p array of non-negative entries (dimensionless).
 */
function diagXtXInverse(R: Float64Array[]): number[] {
  const p = R.length;
  const diag = new Array<number>(p).fill(0);
  for (let j = 0; j < p; j++) {
    // z = row j of R⁻¹, from forward substitution on Rᵀ·z = e_j
    // (Rᵀ is lower triangular; column j of (Rᵀ)⁻¹ equals row j of R⁻¹).
    const z = new Float64Array(p);
    for (let i = 0; i < p; i++) {
      let rhs = i === j ? 1 : 0;
      for (let k = 0; k < i; k++) rhs -= R[k]![i]! * z[k]!;
      z[i] = rhs / R[i]![i]!;
    }
    let sum = 0;
    for (let m = 0; m < p; m++) sum += z[m]! * z[m]!;
    diag[j] = sum;
  }
  return diag;
}

/** Predict y-hat = X·beta for a row set; returns a Float64Array of length X.length. */
function predict(X: Float64Array[], beta: Float64Array): Float64Array {
  const n = X.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    const xi = X[i]!;
    for (let j = 0; j < beta.length; j++) s += xi[j]! * beta[j]!;
    out[i] = s;
  }
  return out;
}

// ------------------------------------------------------------------ public API

/**
 * Fit ordinary least squares on a design matrix: QR solve, standard errors via
 * the R⁻¹ identity, apparent R²/adjR²/RMSE, and a seeded 5-fold CV RMSE
 * (outcome units; null when fewer than 3 folds succeed).
 * Requirements 4.1–4.7
 */
export function fitOLS(
  dm: DesignMatrix,
  seed: number,
): OlsResult | EngineError {
  const X = dm.X;
  const y = dm.y;
  const n = X.length;
  const p = n > 0 ? X[0]!.length : 0;

  // ---- 1. QR fit (propagates INSUFFICIENT_DATA / RANK_DEFICIENT) ----
  const qr = householderQR(X, y);
  if (isEngineError(qr)) return qr;
  const { beta, R } = qr;
  if (!allFinite(beta)) {
    return engineError(
      "NOT_CONVERGED",
      "OLS produced non-finite coefficients.",
    );
  }

  // ---- 2. Residuals, RSS, σ² ----
  const yhat = predict(X, beta);
  let rss = 0;
  for (let i = 0; i < n; i++) {
    const e = y[i]! - yhat[i]!;
    rss += e * e;
  }
  if (!Number.isFinite(rss)) {
    return engineError("NOT_CONVERGED", "OLS residual sum of squares is non-finite.");
  }
  const df = n - p;
  const sigma2 = rss / df; // σ² in squared outcome units

  // ---- 3. Standard errors via diag((XᵀX)⁻¹) from R ----
  const diagInv = diagXtXInverse(R);
  const coefficients: CoefficientEstimate[] = [];
  for (let j = 0; j < p; j++) {
    const name =
      j === 0
        ? "Intercept"
        : dm.columns[j] !== undefined
          ? dm.columns[j]!.name + (dm.columns[j]!.level !== undefined ? `=${dm.columns[j]!.level}` : "")
          : `x${j}`;
    const se = Math.sqrt(sigma2 * diagInv[j]!);
    if (!Number.isFinite(beta[j]!) || !Number.isFinite(se)) {
      return engineError(
        "NOT_CONVERGED",
        `OLS coefficient or standard error is non-finite (column ${j}).`,
      );
    }
    coefficients.push({ name, estimate: beta[j]!, se });
  }

  // ---- 4. Apparent metrics ----
  let yMean = 0;
  for (let i = 0; i < n; i++) yMean += y[i]!;
  yMean /= n;
  let tss = 0;
  for (let i = 0; i < n; i++) {
    const d = y[i]! - yMean;
    tss += d * d;
  }

  const apparentRMSE = Math.sqrt(rss / n);
  let apparentR2: number;
  let apparentAdjR2: number;
  if (tss > 0) {
    apparentR2 = 1 - rss / tss;
    apparentAdjR2 = 1 - ((1 - apparentR2) * (n - 1)) / df;
  } else {
    // Constant y: R² undefined; report the degenerate values 1 / adjusted 1
    // (perfect fit of a zero-variance outcome by the intercept).
    apparentR2 = 1;
    apparentAdjR2 = 1;
  }
  if (
    !Number.isFinite(apparentR2) ||
    !Number.isFinite(apparentAdjR2) ||
    !Number.isFinite(apparentRMSE)
  ) {
    return engineError(
      "NOT_CONVERGED",
      "OLS apparent metrics are non-finite.",
    );
  }

  // ---- 5. 5-fold CV (seeded, deterministic; moved to metrics.ts in 8.2) ----
  const { cvRMSE, cvFoldsUsed } = computeCV_OLS(dm, seed);

  return {
    kind: "ols",
    coefficients,
    metrics: {
      apparentR2,
      apparentAdjR2,
      apparentRMSE,
      cvRMSE,
      cvFoldsUsed,
    },
    droppedRows: dm.droppedRows,
    cvSeed: seed,
  };
}
