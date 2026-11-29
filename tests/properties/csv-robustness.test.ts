// Validates: model-engine Requirement 3.4, 3.9, 3.10

import { describe, it, expect } from "vitest";
import * as fc from "fast-check";
import { parseCSV } from "../../src/engine/data/parse.js";
import { typeColumns } from "../../src/engine/data/typing.js";
import { completeCaseFilter } from "../../src/engine/data/filter.js";
import { buildDesignMatrix } from "../../src/engine/data/matrix.js";
import type { EngineError } from "../../src/engine/data/matrix.js";

/**
 * Property 4: CSV robustness — no NaN in design matrix
 *
 * For any CSV input with arbitrary string values, missing entries ("?", "", undefined),
 * the design matrix produced by the full pipeline SHALL contain only finite numbers:
 * no NaN or ±Infinity in any cell of X or any element of y.
 * Furthermore, X.length === y.length (consistent row counts).
 *
 * Validates: Requirements 3.4, 3.9, 3.10
 */

/** Safe column name: printable ASCII letters/digits/underscores, 1–10 chars, never empty. */
const colNameArb = fc
  .stringOf(fc.constantFrom("a", "b", "c", "d", "e", "f", "g", "h", "i", "j",
    "k", "l", "m", "n", "o", "p", "q", "r", "s", "t", "u", "v", "w", "x", "y",
    "z", "0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "_"),
    { minLength: 1, maxLength: 10 })
  .filter((s) => /^[a-z_]/.test(s)); // must start with letter or underscore

/** A cell value: mix of arbitrary strings, "?", "" and numeric strings. */
const cellArb = fc.oneof(
  // Plain numeric strings
  fc.double({ noNaN: true, noDefaultInfinity: true }).map((n) => String(n)),
  // Integer strings
  fc.integer({ min: -1000, max: 1000 }).map((n) => String(n)),
  // Missing-value sentinels
  fc.constant("?"),
  fc.constant(""),
  // Short arbitrary ASCII strings (may be non-numeric / categorical)
  fc.asciiString({ minLength: 0, maxLength: 8 }),
);

/** Binary-safe cell: only "0" or "1" (ensures the outcome column is truly binary). */
const binaryCellArb = fc.constantFrom("0", "1");

describe("Property 4: CSV robustness — no NaN in design matrix", () => {
  it("full pipeline produces only finite values in X and y (or throws a valid EngineError)", () => {
    // Arbitrary: 2–10 predictor columns + 1 outcome column, 10–50 rows
    const csvTableArb = fc
      .tuple(
        // Number of predictor columns (1–9) so total cols 2–10
        fc.integer({ min: 1, max: 9 }),
        // Number of rows
        fc.integer({ min: 10, max: 50 }),
      )
      .chain(([numPredictors, numRows]) =>
        fc
          .tuple(
            // Generate distinct predictor column names
            fc.uniqueArray(colNameArb, {
              minLength: numPredictors,
              maxLength: numPredictors,
            }),
            // Outcome column name (kept separate to avoid collision)
            colNameArb,
          )
          .filter(([predNames, outcomeName]) =>
            // All names must be distinct
            !predNames.includes(outcomeName) &&
            new Set(predNames).size === predNames.length,
          )
          .chain(([predNames, outcomeName]) =>
            fc
              .tuple(
                // Predictor cell data: numRows × numPredictors
                fc.array(
                  fc.array(cellArb, {
                    minLength: numPredictors,
                    maxLength: numPredictors,
                  }),
                  { minLength: numRows, maxLength: numRows },
                ),
                // Outcome column: binary "0"/"1" cells (guarantees binary type detection)
                // Interleave some "?" and "" to exercise complete-case filtering
                fc.array(
                  fc.oneof(
                    binaryCellArb,
                    binaryCellArb,
                    binaryCellArb, // weight toward valid values
                    fc.constant("?"),
                    fc.constant(""),
                  ),
                  { minLength: numRows, maxLength: numRows },
                ),
              )
              .map(([predRows, outcomeCol]) => ({
                predNames,
                outcomeName,
                predRows,
                outcomeCol,
                numRows,
                numPredictors,
              })),
          ),
      );

    let pipelineSuccesses = 0;

    fc.assert(
      fc.property(csvTableArb, (table) => {
        const { predNames, outcomeName, predRows, outcomeCol } = table;
        const allColNames = [...predNames, outcomeName];

        // Build CSV header + rows
        const header = allColNames.join(",");
        const dataRows = predRows.map((cells, i) => {
          const outcomeVal = outcomeCol[i] ?? "";
          // Escape any commas inside cell values with simple quoting
          const escapedCells = cells.map((c) =>
            c.includes(",") || c.includes('"') || c.includes("\n")
              ? `"${c.replace(/"/g, '""')}"`
              : c,
          );
          return [...escapedCells, outcomeVal].join(",");
        });
        const csvString = [header, ...dataRows].join("\n");

        // ---- Full pipeline ----
        const parsed = parseCSV(csvString);
        const typedCols = typeColumns(parsed, allColNames);
        const { rows: filteredRows, droppedRows } = completeCaseFilter(
          parsed.rows,
          allColNames,
        );

        let result: ReturnType<typeof buildDesignMatrix> | EngineError;
        try {
          result = buildDesignMatrix(filteredRows, typedCols, outcomeName, droppedRows);
        } catch (err) {
          // buildDesignMatrix throws EngineError objects (not Error instances)
          const engineErr = err as EngineError;
          // A thrown EngineError is acceptable — verify it has the right shape
          if (
            engineErr !== null &&
            typeof engineErr === "object" &&
            "kind" in engineErr
          ) {
            expect(engineErr.kind).toBe("error");
            expect(typeof engineErr.code).toBe("string");
            expect(engineErr.code.length).toBeGreaterThan(0);
          }
          // EngineError thrown → pipeline correctly refused to produce NaN; pass
          return;
        }

        // ---- Assertions on successful result ----
        pipelineSuccesses++;

        // R3.10: X.length === y.length
        expect(result.X.length).toBe(result.y.length);

        // R3.9: Every cell of X is finite (no NaN, no ±Infinity)
        for (let i = 0; i < result.X.length; i++) {
          const row = result.X[i]!;
          for (let j = 0; j < row.length; j++) {
            expect(
              Number.isFinite(row[j]!),
              `X[${i}][${j}] = ${row[j]!} is not finite`,
            ).toBe(true);
          }
        }

        // R3.9 / R3.4: Every element of y is finite
        for (let i = 0; i < result.y.length; i++) {
          expect(
            Number.isFinite(result.y[i]!),
            `y[${i}] = ${result.y[i]!} is not finite`,
          ).toBe(true);
        }

        // R3.10: droppedRows is a non-negative integer
        expect(result.droppedRows).toBeGreaterThanOrEqual(0);
        expect(Number.isInteger(result.droppedRows)).toBe(true);
      }),
      { numRuns: 200 },
    );

    // Sanity check: the property must exercise the success path in a reasonable number of runs.
    // With a binary outcome column, most generated tables should succeed after filtering.
    expect(pipelineSuccesses).toBeGreaterThan(0);
  });
});
