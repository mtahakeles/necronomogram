/**
 * Public API barrel for the Necronomogram model engine.
 * Pure TypeScript: no React, no DOM, no network (papaparse is imported
 * only by data/parse.ts for CSV string parsing).
 * No default exports; one-line JSDoc per symbol states units/conventions.
 */

// ------------------------------------------------------------------ data layer

/** Parse a CSV string; returns a dataset with all cell values as strings. */
export { parseCSV } from "./data/parse.js";
/** Classify selected columns as binary / categorical / continuous; levels[0] is the reference level. */
export { inferColumnType, typeColumns } from "./data/typing.js";
/** Complete-case filter: drop rows with missing values in selected columns; returns filtered rows and the dropped count. */
export { completeCaseFilter } from "./data/filter.js";
/** Build the design matrix (row-major Float64Array[], intercept in column 0, no NaN/Infinity in X or y). */
export { buildDesignMatrix } from "./data/matrix.js";

// ------------------------------------------------------------------ fit layer

/** Fit OLS via Householder QR; returns coefficients with standard errors (outcome units) or an EngineError. */
export { fitOLS } from "./fit/ols.js";
/** Fit binary logistic via IRLS (up to 50 steps); returns coefficients with SEs and probability metrics, or an EngineError. */
export { fitLogistic } from "./fit/logistic.js";

// ------------------------------------------------------------------ numeric + metrics

/** expit(z) = 1/(1+e^(−z)); returns a probability strictly inside (0, 1) for finite z. */
export { expit, logit } from "./fit/numeric.js";
/** Mann–Whitney AUC in [0, 1] (dimensionless); NaN when either label class is empty. */
export { computeAUC } from "./fit/metrics.js";
/** Apparent Brier score: mean of (p − y)² over 0/1 labels; dimensionless, lower is better. */
export { computeBrier } from "./fit/metrics.js";
/** Events per variable: min(n1, n0) / p_predictors (smaller outcome class, dummies counted individually). */
export { computeEPV } from "./fit/metrics.js";

// ------------------------------------------------------------------ random

/** mulberry32 seeded PRNG: the same seed always produces the same [0, 1) sequence. */
export { mulberry32, shuffleInPlace } from "./random.js";

// ------------------------------------------------------------------ types

import type { RawRow, ParsedDataset } from "./data/parse.js";
import type { TypedColumn, ColumnType } from "./data/typing.js";
import type { DesignMatrix, EngineError } from "./data/matrix.js";
import type { CoefficientEstimate, OlsResult, OlsMetrics } from "./fit/ols.js";
import type { LogisticResult, LogisticMetrics } from "./fit/logistic.js";
import type { EpvResult } from "./fit/metrics.js";

/** A single CSV row; every value is a raw string (numeric coercion is deferred to matrix building). */
export type { RawRow, ParsedDataset };
/** Column classification plus ordered levels / binary values (reference level at index 0). */
export type { TypedColumn, ColumnType };
/** Row-major design matrix: X (Float64Array[] with intercept in column 0), length-matched y, and column descriptors. */
export type { DesignMatrix };
/** A typed engine error with a machine-readable code and a human-readable message. */
export type { EngineError };
/** A coefficient estimate with its standard error (dimensionless index 0 = intercept). */
export type { CoefficientEstimate };
/** OLS fit result: coefficients, apparent R²/adjR²/RMSE, seeded CV RMSE, dropped-row count, cvSeed. */
export type { OlsResult, OlsMetrics };
/** Logistic fit result: coefficients, apparent AUC/Brier/EPV, stratified CV AUC, separation flags, positiveClass. */
export type { LogisticResult, LogisticMetrics };
/** EPV report: events per variable plus the low-EPV warning flag (< 10). */
export type { EpvResult };

/** The union of successful fit results, discriminated by the `kind` field ("ols" | "logistic"). */
export type FitResult = OlsResult | LogisticResult;
/** The union of successful fit results and typed engine errors, discriminated by the `kind` field. */
export type FitOutcome = FitResult | EngineError;
/** The union of model quality metrics attached to a fit result. */
export type ModelMetrics = OlsMetrics | LogisticMetrics;

// ------------------------------------------------------------------ nomogram + verify

/** Build the validated nomogram model (contributions in logit or outcome units, ranges in raw units). */
export { buildNomogramModel } from "./nomogram/model.js";
export type { NomogramModel, PredictorSpec, NomogramModelOptions } from "./nomogram/model.js";
/** Alignment nomogram layout in mm (y up from the bottom of each scale). */
export { buildAlignmentLayout, combine, MIN_GAP } from "./nomogram/alignment.js";
export type { AlignmentLayout, Scale, VariableScale } from "./nomogram/alignment.js";
/** Points nomogram layout in mm (rows at y mm from the top, tick positions are x in mm). */
export { buildPointsLayout, POINTS_AXIS_WIDTH } from "./nomogram/points.js";
export type { PointsLayout, PointsRow } from "./nomogram/points.js";
/** Tick type and helpers; positions in mm. */
export type { Tick } from "./nomogram/ticks.js";
/** Linear predictor, contributions and raw-row conversion (model units). */
export { linearPredictor, contributionBounds, profileFromRow, SHEET_WIDTH, SHEET_HEIGHT } from "./nomogram/geometry.js";
/** Geometric read-back: lines in mm and the reading on the prediction scale. */
export { readBackAlignment, readBackPoints, alignmentMarkLabels, pointsMarkLabels } from "./verify/readback.js";
export type { ReadBackResult, LineSegment, Profile, MarkOffsets } from "./verify/readback.js";
/** Monte Carlo reading-error certificate (errors in percentage points for logistic models). */
export { runCertificate, DEFAULT_SEED } from "./verify/certificate.js";
export type { Certificate } from "./verify/certificate.js";
