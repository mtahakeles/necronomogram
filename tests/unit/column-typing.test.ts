// Validates: model-engine Requirements 3.2, 3.7
import { describe, it, expect } from "vitest";
import { inferColumnType, typeColumns } from "../../src/engine/data/typing.js";
import type { ParsedDataset } from "../../src/engine/data/parse.js";

describe("inferColumnType", () => {
  it('["0","1","0","1"] → binary, binaryValues includes "0" and "1"', () => {
    const col = inferColumnType(["0", "1", "0", "1"]);
    expect(col.type).toBe("binary");
    expect(col.binaryValues).toBeDefined();
    expect(col.binaryValues).toContain("0");
    expect(col.binaryValues).toContain("1");
  });

  it('["male","female","male"] → binary', () => {
    const col = inferColumnType(["male", "female", "male"]);
    expect(col.type).toBe("binary");
    expect(col.binaryValues).toBeDefined();
    expect(col.binaryValues).toContain("male");
    expect(col.binaryValues).toContain("female");
  });

  it('["male","female","male"] → binaryValues[0] is "male" (more frequent)', () => {
    const col = inferColumnType(["male", "female", "male"]);
    expect(col.binaryValues![0]).toBe("male");
    expect(col.binaryValues![1]).toBe("female");
  });

  it('["1","2","3","4"] with hint "categorical" → categorical, levels by frequency', () => {
    // All have equal frequency (1 each) so first-occurrence order is used
    const col = inferColumnType(["1", "2", "3", "4"], "categorical");
    expect(col.type).toBe("categorical");
    expect(col.levels).toBeDefined();
    // All have frequency 1, so levels in first-occurrence order
    expect(col.levels).toEqual(["1", "2", "3", "4"]);
  });

  it('["1.5","2.3","3.7"] → continuous', () => {
    const col = inferColumnType(["1.5", "2.3", "3.7"]);
    expect(col.type).toBe("continuous");
  });

  it('["a","b","c","d","e"] → categorical (non-numeric)', () => {
    const col = inferColumnType(["a", "b", "c", "d", "e"]);
    expect(col.type).toBe("categorical");
    expect(col.levels).toBeDefined();
    expect(col.levels).toHaveLength(5);
  });

  it('level ordering: ["b","b","a","b","a","c"] → levels[0] = "b" (most frequent)', () => {
    const col = inferColumnType(["b", "b", "a", "b", "a", "c"]);
    expect(col.type).toBe("categorical");
    // b: 3 times, a: 2 times, c: 1 time → sorted by descending frequency
    expect(col.levels![0]).toBe("b");
    expect(col.levels![1]).toBe("a");
    expect(col.levels![2]).toBe("c");
  });

  it("ignores missing values (undefined, empty string, ?)", () => {
    const col = inferColumnType(["yes", undefined, "no", "", "yes", "?"]);
    expect(col.type).toBe("binary");
    expect(col.binaryValues).toContain("yes");
    expect(col.binaryValues).toContain("no");
  });

  it("all-missing values → categorical with no levels (edge case)", () => {
    // No non-missing values seen; firstSeen.length === 0 → allNumeric = false
    // → !allNumeric branch → categorical with empty levels array
    const col = inferColumnType([undefined, "?", ""]);
    expect(col.type).toBe("categorical");
    expect(col.levels).toEqual([]);
  });

  it("numeric integers with ≤ 8 distinct values, no categorical hint → continuous", () => {
    // Without a categorical hint, numeric integers are treated as continuous
    const col = inferColumnType(["1", "2", "3", "4", "5"]);
    expect(col.type).toBe("continuous");
  });

  it("numeric integers with ≤ 8 distinct values WITH categorical hint → categorical", () => {
    const col = inferColumnType(["1", "2", "3", "1", "2"], "categorical");
    expect(col.type).toBe("categorical");
  });
});

describe("typeColumns", () => {
  it("types multiple columns from a dataset", () => {
    const dataset: ParsedDataset = {
      columnNames: ["sex", "age", "score"],
      rows: [
        { sex: "male", age: "30", score: "80" },
        { sex: "female", age: "25", score: "90" },
        { sex: "male", age: "35", score: "70" },
      ],
    };
    const typed = typeColumns(dataset, ["sex", "age", "score"]);
    expect(typed).toHaveLength(3);
    expect(typed[0]!.name).toBe("sex");
    expect(typed[0]!.type).toBe("binary");
    expect(typed[1]!.name).toBe("age");
    expect(typed[1]!.type).toBe("continuous");
    expect(typed[2]!.name).toBe("score");
    expect(typed[2]!.type).toBe("continuous");
  });

  it("applies categorical hints to specified columns", () => {
    const dataset: ParsedDataset = {
      columnNames: ["stage"],
      rows: [
        { stage: "1" },
        { stage: "2" },
        { stage: "3" },
        { stage: "1" },
      ],
    };
    const typed = typeColumns(dataset, ["stage"], { stage: "categorical" });
    expect(typed[0]!.type).toBe("categorical");
  });
});
