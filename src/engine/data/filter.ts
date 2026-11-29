import type { RawRow } from "./parse.js";

/**
 * Applies complete-case analysis over the given columns.
 * Drops any row that has `undefined`, the empty string `""`, or the literal
 * string `"?"` in any of the `selectedCols`.
 * Returns the filtered rows and the number of rows that were dropped.
 * Requirement 3.3, 3.4, 3.10
 */
export function completeCaseFilter(
  rows: RawRow[],
  selectedCols: string[],
): { rows: RawRow[]; droppedRows: number } {
  const filtered: RawRow[] = [];
  let droppedRows = 0;

  for (const row of rows) {
    let complete = true;
    for (const col of selectedCols) {
      // Use hasOwnProperty to guard against prototype-polluting column names.
      const val = Object.prototype.hasOwnProperty.call(row, col) ? row[col] : undefined;
      if (val === undefined || val === "" || val === "?") {
        complete = false;
        break;
      }
    }
    if (complete) {
      filtered.push(row);
    } else {
      droppedRows++;
    }
  }

  return { rows: filtered, droppedRows };
}
