// Validates: model-engine Requirements 7.1, 7.2, 7.4

import { describe, it, expect } from "vitest";
import * as fc from "fast-check";
import {
  parseCSV,
  typeColumns,
  completeCaseFilter,
  buildDesignMatrix,
  fitOLS,
  fitLogistic,
  type FitOutcome,
} from "../../src/engine/index.js";
import {
  datasetArb,
  logisticDatasetArb,
} from "./arbitraries.js";

/**
 * Property (barrel): the public engine API end-to-end.
 *
 * For any synthetic full-rank dataset serialized as CSV, the public barrel
 * (`src/engine/index.ts`) SHALL run the full pipeline
 * parseCSV → typeColumns → completeCaseFilter → buildDesignMatrix → fit
 * and return either a successful fit whose coefficients and metrics are all
 * finite, or a well-formed typed EngineError (kind "error" + code + message).
 * Nothing imports React or touches the DOM (Requirement 7.2); failures are
 * typed errors, never silent NaN fallbacks (Requirement 7.4).
 */

/** Serialize a generated dataset into a CSV string with a binary-safe header. */
function toCsv(
  colNames: string[],
  rows: (string | number)[][],
): string {
  const header = colNames.join(",");
  const body = rows
    .map((r) => r.map((v) => String(v)).join(","))
    .join("\n");
  return `${header}\n${body}`;
}

/** Run the barrel pipeline and fit with `fit`; assert the contract above. */
function runPipeline(
  csv: string,
  colNames: string[],
  outcomeName: string,
  fit: (
    dm: ReturnType<typeof buildDesignMatrix>,
    seed: number,
  ) => FitOutcome,
): FitOutcome {
  const parsed = parseCSV(csv);
  expect(parsed.rows.length).toBeGreaterThan(0);

  const typed = typeColumns(parsed, colNames);
  const { rows, droppedRows } = completeCaseFilter(parsed.rows, colNames);
  expect(rows.length + droppedRows).toBe(parsed.rows.length);

  const dm = buildDesignMatrix(rows, typed, outcomeName, droppedRows);
  expect(dm.X.length).toBe(dm.y.length);

  return fit(dm, 12345);
}

describe("Public engine barrel: full pipeline through src/engine/index.ts", () => {
  it("OLS: full-rank CSV data yields a fit with finite coefficients/metrics or a typed EngineError", () => {
    fc.assert(
      fc.property(datasetArb, ({ k, X, y }) => {
        const predNames = Array.from({ length: k }, (_, j) => `x${j}`);
        const outcomeName = "y";
        const csv = toCsv(
          [...predNames, outcomeName],
          X.map((row, i) => [...row, y[i]!]),
        );

        const result = runPipeline(csv, [...predNames, outcomeName], "y", fitOLS);

        if (result.kind === "error") {
          // Requirement 7.4: descriptive typed error, never silent failure
          expect(typeof result.code).toBe("string");
          expect(result.code.length).toBeGreaterThan(0);
          expect(result.message.length).toBeGreaterThan(0);
          return;
        }

        // Successful OLS fit: every coefficient and SE finite, metrics finite
        expect(result.kind).toBe("ols");
        if (result.kind !== "ols") return;
        for (const c of result.coefficients) {
          expect(Number.isFinite(c.estimate)).toBe(true);
          expect(Number.isFinite(c.se)).toBe(true);
        }
        expect(result.metrics.apparentRMSE).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(result.metrics.apparentR2)).toBe(true);
        expect(Number.isFinite(result.metrics.apparentAdjR2)).toBe(true);
        expect(result.droppedRows).toBe(0); // generated data has no missing cells
        expect(result.cvSeed).toBe(12345);
      }),
      { numRuns: 50 },
    );
  });

  it("Logistic: binary-outcome CSV yields finite coefficients or a typed EngineError", () => {
    fc.assert(
      fc.property(logisticDatasetArb, ({ k, X, yb }) => {
        const predNames = Array.from({ length: k }, (_, j) => `x${j}`);
        const outcomeName = "disease";
        const csv = toCsv(
          [...predNames, outcomeName],
          X.map((row, i) => [...row, yb[i]!]),
        );

        const result = runPipeline(
          csv,
          [...predNames, outcomeName],
          "disease",
          fitLogistic,
        );

        if (result.kind === "error") {
          expect(typeof result.code).toBe("string");
          expect(result.message.length).toBeGreaterThan(0);
          return;
        }

        expect(result.kind).toBe("logistic");
        if (result.kind !== "logistic") return;
        for (const c of result.coefficients) {
          expect(Number.isFinite(c.estimate)).toBe(true);
        }
        expect(Number.isFinite(result.metrics.apparentAUC)).toBe(true);
        expect(Number.isFinite(result.metrics.apparentBrier)).toBe(true);
        expect(result.metrics.epv).toBeGreaterThan(0);
      }),
      { numRuns: 50 },
    );
  });
});
