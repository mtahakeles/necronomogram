import Papa from "papaparse";

/** A single row from a parsed CSV; all values are strings (numeric coercion deferred to matrix.ts). */
export interface RawRow {
  [columnName: string]: string | undefined;
}

/** The result of parsing a CSV string — raw string rows and ordered column names. */
export interface ParsedDataset {
  rows: RawRow[];
  columnNames: string[];
}

/**
 * Parse a CSV string into a `ParsedDataset`.
 * Uses papaparse with `header: true`, `skipEmptyLines: true`, and `dynamicTyping: false`
 * so every cell value remains a string; numeric interpretation is deferred to matrix.ts.
 */
export function parseCSV(csv: string): ParsedDataset {
  const result = Papa.parse<RawRow>(csv, {
    header: true,
    skipEmptyLines: true,
    dynamicTyping: false,
  });

  const columnNames: string[] = result.meta.fields ?? [];
  const rows: RawRow[] = result.data;

  return { rows, columnNames };
}
