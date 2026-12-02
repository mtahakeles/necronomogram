import type { DesignMatrix, EngineError } from "../data/matrix.js";
import { householderQR } from "./qr.js";
import { mulberry32, shuffleInPlace } from "../random.js";
import { expit } from "./numeric.js";
import type { LogisticResult } from "./logistic.js";

// ------------------------------------------------------------------ shared CV helpers

/**
 * Build a sub-design-matrix from a set of row indices (columns shared by
 * reference; droppedRows reset to 0 — the count belongs to the full matrix).
 */
function subMatrix(dm: DesignMatrix, idx: number[]): DesignMatrix {
  return {
    X: idx.map((i) => dm.X[i]!),
    y: Float64Array.from(idx.map((i) => dm.y[i]!)),
    droppedRows: 0,
    columns: dm.columns,
    positiveClass: dm.positiveClass,
  };
}

/** Type guard: narrows a fit union to its EngineError branch. */
function isEngineError<T>(v: T | EngineError): v is EngineError {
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
 * Number of rows in a fold: 5 contiguous folds over n shuffled rows, fold f
 * covers [floor(f·n/5), floor((f+1)·n/5)).
 */
const N_FOLDS = 5;
/** Minimum folds that must succeed before a CV number is reported. */
const MIN_FOLDS = 3;

// ------------------------------------------------------------------ 5-fold CV (OLS)

/**
 * 5-fold cross-validated RMSE for a linear model (outcome units).
 * Row indices are shuffled once with mulberry32(seed) (NOT stratified —
 * key design decision, statistics.md §2), split into 5 contiguous folds;
 * each fold is predicted by a Householder-QR fit on the remaining 4.
 * Folds that fail (RANK_DEFICIENT / INSUFFICIENT_DATA / non-finite output)
 * are skipped. cvRMSE is null when fewer than 3 folds succeed.
 * Requirements 4.4, 7.5.
 */
export function computeCV_OLS(
  dm: DesignMatrix,
  seed: number,
): { cvRMSE: number | null; cvFoldsUsed: number } {
  const n = dm.X.length;
  const p = n > 0 ? dm.X[0]!.length : 0;
  if (n < N_FOLDS || p === 0) return { cvRMSE: null, cvFoldsUsed: 0 };

  const indices = Array.from({ length: n }, (_, i) => i);
  shuffleInPlace(indices, mulberry32(seed));

  let cvFoldsUsed = 0;
  let sumSq = 0;
  let totalTest = 0;

  for (let f = 0; f < N_FOLDS; f++) {
    const start = Math.floor((f * n) / N_FOLDS);
    const end = Math.floor(((f + 1) * n) / N_FOLDS);
    const testIdx = indices.slice(start, end);
    if (testIdx.length === 0) continue;
    const trainIdx = indices.filter((i) => i < start || i >= end);
    if (trainIdx.length === 0) continue;

    const train = subMatrix(dm, trainIdx);
    const fit = householderQR(train.X, train.y);
    if (isEngineError(fit)) continue; // RANK_DEFICIENT / INSUFFICIENT_DATA
    if (!allFinite(fit.beta)) continue;

    // Predict the held-out fold: ŷ = X_test · β, accumulate squared errors.
    let foldSq = 0;
    let ok = true;
    for (const i of testIdx) {
      const xi = dm.X[i]!;
      let yhat = 0;
      for (let j = 0; j < fit.beta.length; j++) yhat += xi[j]! * fit.beta[j]!;
      if (!Number.isFinite(yhat)) {
        ok = false;
        break;
      }
      const e = dm.y[i]! - yhat;
      foldSq += e * e;
    }
    if (!ok) continue;

    cvFoldsUsed++;
    sumSq += foldSq;
    totalTest += testIdx.length;
  }

  if (cvFoldsUsed < MIN_FOLDS || totalTest === 0) {
    return { cvRMSE: null, cvFoldsUsed };
  }
  return { cvRMSE: Math.sqrt(sumSq / totalTest), cvFoldsUsed };
}

// ------------------------------------------------------------------ 5-fold CV (logistic)

/** Signature of a logistic fitter: takes a design matrix, returns a result or error. */
export type LogisticFitter = (
  dm: DesignMatrix,
) => LogisticResult | EngineError;

/**
 * 5-fold STRATIFIED cross-validated AUC for a logistic model (dimensionless,
 * in [0, 1]). Positive- and negative-label indices are shuffled with one
 * shared PRNG — mulberry32(seed) shuffles the positives, then the SAME PRNG
 * sequence continues to shuffle the negatives (documented determinism: one
 * seed, one stream) — and dealt round-robin to folds 0…4, so every fold
 * receives both classes. Each fold is scored by an IRLS fit (`fit`, called
 * with the 4 training folds) via apparent AUC on the held-out fold. Folds
 * that fail (INSUFFICIENT_DATA / RANK_DEFICIENT / NOT_CONVERGED / separation
 * / one-class test set) are skipped. cvAUC is the mean of the fold AUCs, or
 * null when fewer than 3 folds succeed.
 * Requirements 6.2, 7.5.
 */
export function computeCV_Logistic(
  dm: DesignMatrix,
  seed: number,
  fit: LogisticFitter,
): { cvAUC: number | null; cvFoldsUsed: number } {
  const n = dm.X.length;
  const p = n > 0 ? dm.X[0]!.length : 0;
  if (n < N_FOLDS || p === 0) return { cvAUC: null, cvFoldsUsed: 0 };

  const positives: number[] = [];
  const negatives: number[] = [];
  for (let i = 0; i < n; i++) {
    if (dm.y[i]! === 1) positives.push(i);
    else if (dm.y[i]! === 0) negatives.push(i);
    else return { cvAUC: null, cvFoldsUsed: 0 }; // non-binary outcome
  }
  // Need at least one member of each class per fold to stratify.
  if (positives.length < N_FOLDS || negatives.length < N_FOLDS) {
    return { cvAUC: null, cvFoldsUsed: 0 };
  }

  // One PRNG, one stream: positives first, negatives continue the sequence.
  const rand = mulberry32(seed);
  shuffleInPlace(positives, rand);
  shuffleInPlace(negatives, rand);

  // Round-robin fold assignment: fold k gets every N_FOLDS-th member of each
  // shuffled class list, preserving class balance across folds.
  const folds: number[][] = Array.from({ length: N_FOLDS }, () => []);
  positives.forEach((idx, k) => folds[k % N_FOLDS]!.push(idx));
  negatives.forEach((idx, k) => folds[k % N_FOLDS]!.push(idx));
  const foldOf = new Int32Array(n);
  for (let f = 0; f < N_FOLDS; f++) {
    for (const i of folds[f]!) foldOf[i] = f;
  }

  let cvFoldsUsed = 0;
  let aucSum = 0;

  for (let f = 0; f < N_FOLDS; f++) {
    const testIdx = folds[f]!;
    const trainIdx: number[] = [];
    for (let i = 0; i < n; i++) {
      if (foldOf[i] !== f) trainIdx.push(i);
    }
    if (trainIdx.length === 0 || testIdx.length === 0) continue;

    const result = fit(subMatrix(dm, trainIdx));
    if (isEngineError(result)) continue;
    if (result.separationFlag) continue; // unreliable fit: skip fold

    // β from the fit; predict the held-out fold.
    const beta = Float64Array.from(
      result.coefficients.map((c) => c.estimate),
    );
    if (!allFinite(beta)) continue;

    const probs = new Float64Array(testIdx.length);
    const labels = new Float64Array(testIdx.length);
    let ok = true;
    for (let t = 0; t < testIdx.length; t++) {
      const xi = dm.X[testIdx[t]!]!;
      let lp = 0;
      for (let j = 0; j < beta.length; j++) lp += xi[j]! * beta[j]!;
      const prob = expit(lp);
      if (!Number.isFinite(prob)) {
        ok = false;
        break;
      }
      probs[t] = prob;
      labels[t] = dm.y[testIdx[t]!]!;
    }
    if (!ok) continue;

    const auc = computeAUC(probs, labels); // NaN when the test fold is one-class
    if (!Number.isFinite(auc)) continue;

    cvFoldsUsed++;
    aucSum += auc;
  }

  if (cvFoldsUsed < MIN_FOLDS) {
    return { cvAUC: null, cvFoldsUsed };
  }
  return { cvAUC: aucSum / cvFoldsUsed, cvFoldsUsed };
}

// ------------------------------------------------------------------ AUC

/**
 * Apparent AUC via the Mann–Whitney formulation, computed in O(n log n) by
 * sorting (prob, label) pairs by probability ascending and using mid-ranks for
 * ties: AUC = (Σ ranks of positives − n1(n1+1)/2) / (n1·n0).
 * Labels must be 0/1; returns NaN when either class is empty (n1 = 0 or
 * n0 = 0) — callers must guard before display. Requirement 6.1.
 */
export function computeAUC(
  probs: Float64Array,
  labels: Float64Array,
): number {
  const n = probs.length;
  if (n !== labels.length || n === 0) return NaN;

  let n1 = 0;
  let n0 = 0;
  for (let i = 0; i < n; i++) {
    const yi = labels[i]!;
    if (yi === 1) n1++;
    else if (yi === 0) n0++;
    else return NaN; // non-binary label: undefined
  }
  if (n1 === 0 || n0 === 0) return NaN;

  // Sort (prob, label) pairs by probability ascending.
  const pairs: Array<{ p: number; y: number }> = Array.from(
    { length: n },
    (_, i) => ({ p: probs[i]!, y: labels[i]! }),
  );
  pairs.sort((a, b) => a.p - b.p);

  // Mid-ranks: tied observations share the average of their 1-based rank
  // positions. Sum the ranks of the positives.
  let rankSumPositives = 0;
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && pairs[j + 1]!.p === pairs[i]!.p) j++;
    // ranks i+1 .. j+1 share average rank (i + j) / 2 + 1
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) {
      if (pairs[k]!.y === 1) rankSumPositives += avgRank;
    }
    i = j + 1;
  }

  return (rankSumPositives - (n1 * (n1 + 1)) / 2) / (n1 * n0);
}

// ------------------------------------------------------------------ Brier

/**
 * Apparent (in-sample) Brier score: mean of (p_i − y_i)² over all n rows,
 * with labels in {0, 1}; dimensionless, lower is better. Requirement 6.3.
 */
export function computeBrier(
  probs: Float64Array,
  labels: Float64Array,
): number {
  const n = probs.length;
  if (n !== labels.length || n === 0) return NaN;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const e = probs[i]! - labels[i]!;
    sum += e * e;
  }
  return sum / n;
}

// ------------------------------------------------------------------ EPV

/** EPV outcome: epv is events-per-variable; lowEpvWarning is true when epv < 10. */
export interface EpvResult {
  /** min(n1, n0) / p_predictors; Infinity when there are no predictors. */
  epv: number;
  /** True when epv < 10 (Peduzzi et al. 1996 threshold). */
  lowEpvWarning: boolean;
}

/**
 * Events per variable: EPV = min(n1, n0) / p_predictors where n1/n0 are the
 * 0/1 outcome class sizes (the SMALLER class drives EPV — key design
 * decision, Peduzzi et al. 1996) and p_predictors counts design-matrix columns
 * excluding the intercept (dummies counted individually). Returns
 * lowEpvWarning = true when EPV < 10; degenerate classes (n1 or n0 = 0) give
 * epv = 0 with the warning; p_predictors = 0 gives Infinity without warning.
 * Requirement 6.4.
 */
export function computeEPV(dm: DesignMatrix): EpvResult {
  const pPredictors = Math.max(0, dm.columns.length - 1);

  let n1 = 0;
  const n = dm.y.length;
  for (let i = 0; i < n; i++) {
    if (dm.y[i]! === 1) n1++;
  }
  const n0 = n - n1;

  if (pPredictors === 0) {
    // No predictors: EPV is undefined by the ratio; treat as unbounded.
    return { epv: Infinity, lowEpvWarning: false };
  }

  const smaller = Math.min(n1, n0);
  const epv = smaller / pPredictors;
  return { epv, lowEpvWarning: epv < 10 };
}
