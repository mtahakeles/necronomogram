import type { RawRow } from "./parse.js";
import type { TypedColumn } from "./typing.js";

// ------------------------------------------------------------------ exported types

/**
 * A fully assembled design matrix ready for fitting.
 * X is row-major (Float64Array[]), column 0 is the intercept.
 * y is the outcome vector; both have the same length (n complete cases).
 * Requirement 3.5, 3.6, 3.8, 3.9, 3.10
 */
export interface DesignMatrix {
  /** n × p matrix (intercept in column 0). Stored row-major as Float64Array[]. */
  X: Float64Array[];
  /** Length-n outcome vector. */
  y: Float64Array;
  /** Number of rows dropped by complete-case analysis. */
  droppedRows: number;
  /** Column descriptors for X (index 0 = intercept). */
  columns: Array<{ name: string; level?: string }>;
  /**
   * When the outcome is binary, the RAW outcome value mapped to 1.0
   * (binaryValues[1]); absent for continuous outcomes. Requirement 3.5.
   */
  positiveClass?: string;
}

/**
 * A typed error returned (or thrown) by the engine when computation cannot proceed.
 * Never silently swallowed — every failure path uses this type.
 */
export interface EngineError {
  kind: "error";
  code:
    | "RANK_DEFICIENT"
    | "NOT_CONVERGED"
    | "SEPARATION"
    | "BAD_OUTCOME"
    | "PARSE_ERROR"
    | "INSUFFICIENT_DATA"
    | "ZERO_RANGE"
    | "DOES_NOT_FIT"
    | "UNSUPPORTED_MODEL"
    | "OUT_OF_RANGE";
  message: string;
}

// ------------------------------------------------------------------ helpers

/** Create an EngineError object (thrown for BAD_OUTCOME / PARSE_ERROR from this module). */
function engineError(
  code: EngineError["code"],
  message: string,
): EngineError {
  return { kind: "error", code, message };
}

/**
 * Returns true when the binary column's two distinct values are exactly the
 * numeric characters "0" and "1".  When true, we keep the column as a single
 * numeric 0/1 column instead of treatment-coding it.
 * Key design decision: Property 1 (logistic closed form) depends on this.
 */
function isNumericBinary(binaryValues: [string, string]): boolean {
  const a = Number(binaryValues[0].trim());
  const b = Number(binaryValues[1].trim());
  // Accepts "0", "0.0", "1", "1.0" etc. � compares numerically, not by string identity.
  return Number.isFinite(a) && Number.isFinite(b) && ((a === 0 && b === 1) || (a === 1 && b === 0));
}

// ------------------------------------------------------------------ main export

/**
 * Build a DesignMatrix from complete-case-filtered rows and typed columns.
 * Pass the `droppedRows` count from `completeCaseFilter` so callers can
 * propagate it into the returned DesignMatrix without an extra wrapper.
 *
 * Column layout of X:
 *   col 0            — intercept (all 1.0)
 *   continuous cols  — raw parseFloat value (one column each)
 *   numeric binary   — single 0/1 column (values are exactly "0" and "1")
 *   other binary     — one dummy column; binaryValues[1] → 1, binaryValues[0] → 0
 *   categorical      — k−1 dummy columns (treatment coding); levels[0] is reference
 *
 * Throws EngineError with:
 *   BAD_OUTCOME  — outcome column has type "categorical" (cannot be an outcome vector)
 *   PARSE_ERROR  — a predictor value cannot be converted to a finite float
 *
 * Guarantees: no NaN or ±Infinity in X or y; X.length === y.length.
 * Requirements 3.5, 3.6, 3.8, 3.9, 3.10
 */
export function buildDesignMatrix(
  rows: RawRow[],
  typedCols: TypedColumn[],
  outcomeName: string,
  droppedRows = 0,
): DesignMatrix {
  const n = rows.length;

  // ---- Identify and validate the outcome column ----
  const outcomeCol = typedCols.find((c) => c.name === outcomeName);
  if (outcomeCol === undefined) {
    throw engineError(
      "BAD_OUTCOME",
      `Outcome column "${outcomeName}" was not found in the typed columns.`,
    );
  }
  if (outcomeCol.type === "categorical") {
    throw engineError(
      "BAD_OUTCOME",
      `Outcome column "${outcomeName}" is categorical and cannot be used as a regression outcome.`,
    );
  }

  // ---- Separate predictor columns (all typed cols except the outcome) ----
  const predictorCols = typedCols.filter((c) => c.name !== outcomeName);

  // ---- Build column descriptors for X ----
  const columns: Array<{ name: string; level?: string }> = [{ name: "Intercept" }];
  for (const col of predictorCols) {
    if (col.type === "continuous") {
      columns.push({ name: col.name });
    } else if (col.type === "binary") {
      const bv = col.binaryValues!;
      if (isNumericBinary(bv)) {
        // Single numeric 0/1 column — no dummy encoding
        columns.push({ name: col.name });
      } else {
        // Treatment-coded dummy for binaryValues[1] vs binaryValues[0] (reference)
        columns.push({ name: col.name, level: bv[1] });
      }
    } else {
      // categorical: k−1 dummies; levels[0] is the reference (all zeros)
      const levels = col.levels!;
      for (let j = 1; j < levels.length; j++) {
        columns.push({ name: col.name, level: levels[j] });
      }
    }
  }

  const p = columns.length; // number of design-matrix columns

  // ---- Allocate output arrays ----
  const X: Float64Array[] = Array.from({ length: n }, () => new Float64Array(p));
  const y = new Float64Array(n);

  // ---- Outcome mapping (hoisted; Req 3.5: show the user which value is 1) ----
  // binaryValues[0] → 0.0, binaryValues[1] → 1.0; positiveClass records the
  // RAW outcome value mapped to 1 so LogisticResult can report it.
  const outcomeBv1 = outcomeCol.type === "binary" ? outcomeCol.binaryValues![1] : undefined;
  const positiveClass = outcomeBv1;

  // ---- Fill X (row-major) and y ----
  for (let i = 0; i < n; i++) {
    const row = rows[i]!;
    const xi = X[i]!;

    // Column 0: intercept
    xi[0] = 1.0;

    // Predictor columns
    let colIdx = 1;
    for (const col of predictorCols) {
      // Guard against prototype-polluting column names (e.g. "__proto__").
      const rawVal = Object.prototype.hasOwnProperty.call(row, col.name)
        ? (row[col.name] as string)
        : undefined;

      if (col.type === "continuous") {
        const v = parseFloat(rawVal ?? "");
        if (!Number.isFinite(v)) {
          throw engineError(
            "PARSE_ERROR",
            `Column "${col.name}" contains a non-numeric value that could not be parsed: '${rawVal}'.`,
          );
        }
        xi[colIdx++] = v;
      } else if (col.type === "binary") {
        const bv = col.binaryValues!;
        if (isNumericBinary(bv)) {
          const v = parseFloat(rawVal ?? "");
          if (!Number.isFinite(v)) {
            throw engineError(
              "PARSE_ERROR",
              `Column "${col.name}" contains a non-numeric value that could not be parsed: '${rawVal}'.`,
            );
          }
          xi[colIdx++] = v;
        } else {
          // Treatment coding: binaryValues[1] → 1, binaryValues[0] → 0
          xi[colIdx++] = rawVal === bv[1] ? 1.0 : 0.0;
        }
      } else {
        // categorical: k−1 dummy columns
        const levels = col.levels!;
        for (let j = 1; j < levels.length; j++) {
          xi[colIdx++] = rawVal === levels[j] ? 1.0 : 0.0;
        }
      }
    }

    // ---- Outcome vector y ----
    // Guard against prototype-polluting column names (e.g. "__proto__").
    const rawOutcome = Object.prototype.hasOwnProperty.call(row, outcomeName)
      ? (row[outcomeName] as string)
      : undefined;
    if (outcomeCol.type === "binary") {
      // binaryValues[0] → 0.0, binaryValues[1] → 1.0
      y[i] = rawOutcome === outcomeBv1 ? 1.0 : 0.0;
    } else {
      // continuous
      const v = parseFloat(rawOutcome ?? "");
      if (!Number.isFinite(v)) {
        throw engineError(
          "BAD_OUTCOME",
          `Outcome column "${outcomeName}" contains a non-numeric value that could not be parsed: '${rawOutcome}'.`,
        );
      }
      y[i] = v;
    }
  }

  // ---- Final NaN/Infinity guard (belt-and-suspenders) ----
  for (let i = 0; i < n; i++) {
    const xi = X[i]!;
    for (let j = 0; j < p; j++) {
      if (!Number.isFinite(xi[j]!)) {
        throw engineError(
          "PARSE_ERROR",
          `Non-finite value detected in design matrix at row ${i}, column ${j} ("${columns[j]!.name}").`,
        );
      }
    }
    if (!Number.isFinite(y[i]!)) {
      throw engineError(
        "BAD_OUTCOME",
        `Non-finite value detected in outcome vector at row ${i}.`,
      );
    }
  }

  return { X, y, droppedRows, columns, positiveClass };
}