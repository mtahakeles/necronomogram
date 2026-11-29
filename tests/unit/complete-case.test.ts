// Validates: model-engine Requirements 3.3, 3.4, 3.10
import { describe, it, expect } from "vitest";
import { completeCaseFilter } from "../../src/engine/data/filter.js";
import type { RawRow } from "../../src/engine/data/parse.js";

function makeRows(data: Array<Record<string, string | undefined>>): RawRow[] {
  return data as RawRow[];
}

describe("completeCaseFilter", () => {
  it('5 rows, 1 has "?" → 4 rows returned, droppedRows = 1', () => {
    const rows = makeRows([
      { x: "1", y: "10" },
      { x: "2", y: "20" },
      { x: "?", y: "30" },
      { x: "4", y: "40" },
      { x: "5", y: "50" },
    ]);
    const { rows: filtered, droppedRows } = completeCaseFilter(rows, ["x", "y"]);
    expect(filtered).toHaveLength(4);
    expect(droppedRows).toBe(1);
  });

  it('5 rows, 1 has "" → 4 rows returned, droppedRows = 1', () => {
    const rows = makeRows([
      { x: "1", y: "10" },
      { x: "2", y: "20" },
      { x: "", y: "30" },
      { x: "4", y: "40" },
      { x: "5", y: "50" },
    ]);
    const { rows: filtered, droppedRows } = completeCaseFilter(rows, ["x", "y"]);
    expect(filtered).toHaveLength(4);
    expect(droppedRows).toBe(1);
  });

  it("5 rows, 1 has undefined in a selected column → 4 rows returned, droppedRows = 1", () => {
    const rows = makeRows([
      { x: "1", y: "10" },
      { x: "2", y: "20" },
      { x: undefined, y: "30" },
      { x: "4", y: "40" },
      { x: "5", y: "50" },
    ]);
    const { rows: filtered, droppedRows } = completeCaseFilter(rows, ["x", "y"]);
    expect(filtered).toHaveLength(4);
    expect(droppedRows).toBe(1);
  });

  it("all 5 rows complete → 5 rows returned, droppedRows = 0", () => {
    const rows = makeRows([
      { x: "1", y: "10" },
      { x: "2", y: "20" },
      { x: "3", y: "30" },
      { x: "4", y: "40" },
      { x: "5", y: "50" },
    ]);
    const { rows: filtered, droppedRows } = completeCaseFilter(rows, ["x", "y"]);
    expect(filtered).toHaveLength(5);
    expect(droppedRows).toBe(0);
  });

  it("multiple missing values in different rows → correct drop count", () => {
    const rows = makeRows([
      { a: "1", b: "10" },
      { a: "?", b: "20" },   // missing a
      { a: "3", b: "" },     // missing b
      { a: "4", b: "40" },
      { a: undefined, b: "50" }, // missing a
    ]);
    const { rows: filtered, droppedRows } = completeCaseFilter(rows, ["a", "b"]);
    expect(filtered).toHaveLength(2);
    expect(droppedRows).toBe(3);
  });

  it("missing value in a non-selected column does not drop the row", () => {
    const rows = makeRows([
      { x: "1", y: "10", z: "?" },
      { x: "2", y: "20", z: "" },
      { x: "3", y: "30", z: undefined },
    ]);
    // Only checking x and y — z is irrelevant
    const { rows: filtered, droppedRows } = completeCaseFilter(rows, ["x", "y"]);
    expect(filtered).toHaveLength(3);
    expect(droppedRows).toBe(0);
  });

  it("empty input → 0 rows, droppedRows = 0", () => {
    const { rows: filtered, droppedRows } = completeCaseFilter([], ["x"]);
    expect(filtered).toHaveLength(0);
    expect(droppedRows).toBe(0);
  });

  it("filtered rows and droppedRows always sum to the original row count", () => {
    const rows = makeRows([
      { x: "1" },
      { x: "?" },
      { x: "" },
      { x: undefined },
      { x: "5" },
    ]);
    const { rows: filtered, droppedRows } = completeCaseFilter(rows, ["x"]);
    expect(filtered.length + droppedRows).toBe(rows.length);
  });
});
