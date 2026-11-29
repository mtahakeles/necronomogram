// Validates: model-engine Requirement 3.1
import { describe, it, expect } from "vitest";
import { parseCSV } from "../../src/engine/data/parse.js";

describe("parseCSV", () => {
  it("parses a known CSV string — 3 columns, 5 rows", () => {
    const csv = `name,age,score\nAlice,30,80\nBob,25,90\nCarol,35,70\nDave,28,85\nEve,32,88`;
    const { rows, columnNames } = parseCSV(csv);
    expect(rows).toHaveLength(5);
    expect(columnNames).toEqual(["name", "age", "score"]);
    expect(rows[0]).toEqual({ name: "Alice", age: "30", score: "80" });
    expect(rows[4]).toEqual({ name: "Eve", age: "32", score: "88" });
  });

  it("parses an empty CSV — 0 rows", () => {
    const csv = `col1,col2,col3\n`;
    const { rows, columnNames } = parseCSV(csv);
    expect(rows).toHaveLength(0);
    expect(columnNames).toEqual(["col1", "col2", "col3"]);
  });

  it("skips empty lines — correct row count", () => {
    // skipEmptyLines: true means blank lines between data rows are ignored
    const csv = `a,b,c\n1,2,3\n\n4,5,6\n\n7,8,9`;
    const { rows } = parseCSV(csv);
    expect(rows).toHaveLength(3);
  });

  it("parses a header and verifies column names", () => {
    const csv = `age,sex,bmi,disease\n45,male,27.5,1\n60,female,30.1,0`;
    const { rows, columnNames } = parseCSV(csv);
    expect(columnNames).toEqual(["age", "sex", "bmi", "disease"]);
    expect(rows).toHaveLength(2);
  });

  it("all values remain strings (dynamicTyping: false)", () => {
    const csv = `x,y\n1,2\n3,4`;
    const { rows } = parseCSV(csv);
    expect(typeof rows[0]!["x"]).toBe("string");
    expect(typeof rows[0]!["y"]).toBe("string");
  });

  it("handles a single data row", () => {
    const csv = `col\nvalue`;
    const { rows, columnNames } = parseCSV(csv);
    expect(columnNames).toEqual(["col"]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!["col"]).toBe("value");
  });
});
