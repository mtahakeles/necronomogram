// Validates: model-engine Requirements 3.5, 3.6, 3.8, 3.9, 3.10
import { describe, it, expect } from "vitest";
import { buildDesignMatrix } from "../../src/engine/data/matrix.js";
import { completeCaseFilter } from "../../src/engine/data/filter.js";
import type { RawRow } from "../../src/engine/data/parse.js";
import type { TypedColumn } from "../../src/engine/data/typing.js";
import type { EngineError } from "../../src/engine/data/matrix.js";

// ------------------------------------------------------------------ helpers

function row(data: Record<string, string | undefined>): RawRow {
  return data as RawRow;
}

/** Extract one full column from X by column index (across all rows). */
function col(X: Float64Array[], idx: number): number[] {
  return X.map((r) => r[idx]!);
}

// ------------------------------------------------------------------ numeric binary 0/1 — stays single column

describe("numeric binary 0/1 column — single column, not dummy-encoded", () => {
  it("a numeric binary predictor with values '0' and '1' stays as a single 0/1 column", () => {
    const rows: RawRow[] = [
      row({ treatment: "0", outcome: "1.0" }),
      row({ treatment: "1", outcome: "2.0" }),
      row({ treatment: "0", outcome: "1.5" }),
      row({ treatment: "1", outcome: "2.5" }),
    ];

    const typedCols: TypedColumn[] = [
      { name: "treatment", type: "binary", binaryValues: ["0", "1"] },
      { name: "outcome", type: "continuous" },
    ];

    const dm = buildDesignMatrix(rows, typedCols, "outcome");

    // Design matrix columns: intercept (col 0) + treatment (col 1)
    expect(dm.columns).toHaveLength(2);
    expect(dm.columns[0]!.name).toBe("Intercept");
    expect(dm.columns[1]!.name).toBe("treatment");
    // No "level" on a numeric binary column
    expect(dm.columns[1]!.level).toBeUndefined();

    // treatment values must map to 0 and 1 directly
    const treatmentVals = col(dm.X, 1);
    expect(treatmentVals).toEqual([0, 1, 0, 1]);
  });

  it("numeric binary predictor — X has exactly 2 columns (intercept + 1 predictor)", () => {
    const rows: RawRow[] = [
      row({ flag: "0", y: "5" }),
      row({ flag: "1", y: "10" }),
    ];
    const typedCols: TypedColumn[] = [
      { name: "flag", type: "binary", binaryValues: ["0", "1"] },
      { name: "y", type: "continuous" },
    ];
    const dm = buildDesignMatrix(rows, typedCols, "y");
    expect(dm.X[0]).toHaveLength(2);
    expect(dm.columns).toHaveLength(2);
  });
});

// ------------------------------------------------------------------ string binary — treatment-coded dummy

describe("string binary column — gets one dummy column", () => {
  it('"yes"/"no" binary predictor gets one dummy column (treatment coding)', () => {
    const rows: RawRow[] = [
      row({ exposed: "yes", outcome: "1.0" }),
      row({ exposed: "no", outcome: "0.5" }),
      row({ exposed: "yes", outcome: "1.1" }),
      row({ exposed: "no", outcome: "0.4" }),
    ];

    // "yes" appears twice, "no" twice — tie → first-occurrence wins → "yes" is reference
    const typedCols: TypedColumn[] = [
      { name: "exposed", type: "binary", binaryValues: ["yes", "no"] },
      { name: "outcome", type: "continuous" },
    ];

    const dm = buildDesignMatrix(rows, typedCols, "outcome");

    // intercept + 1 dummy column
    expect(dm.columns).toHaveLength(2);
    expect(dm.columns[1]!.name).toBe("exposed");
    expect(dm.columns[1]!.level).toBe("no"); // binaryValues[1]
  });

  it("binaryValues[1] → 1.0, binaryValues[0] → 0.0 in the dummy column", () => {
    const rows: RawRow[] = [
      row({ sex: "male", y: "5" }),
      row({ sex: "female", y: "10" }),
      row({ sex: "male", y: "7" }),
    ];
    // male appears twice → reference (binaryValues[0] = "male"); female → dummy = 1
    const typedCols: TypedColumn[] = [
      { name: "sex", type: "binary", binaryValues: ["male", "female"] },
      { name: "y", type: "continuous" },
    ];
    const dm = buildDesignMatrix(rows, typedCols, "y");
    const dummyVals = col(dm.X, 1);
    expect(dummyVals).toEqual([0, 1, 0]); // female → 1, male → 0
  });
});

// ------------------------------------------------------------------ categorical — k-1 dummy columns

describe("categorical column — k−1 dummy columns", () => {
  it("3-level categorical predictor produces 2 dummy columns", () => {
    const rows: RawRow[] = [
      row({ group: "A", y: "1" }),
      row({ group: "B", y: "2" }),
      row({ group: "C", y: "3" }),
      row({ group: "A", y: "4" }),
      row({ group: "B", y: "5" }),
    ];

    // A: 2, B: 2, C: 1 → levels[0] = "A" (or "B" — tie; first-occurrence wins → A)
    const typedCols: TypedColumn[] = [
      {
        name: "group",
        type: "categorical",
        levels: ["A", "B", "C"], // A is reference
      },
      { name: "y", type: "continuous" },
    ];

    const dm = buildDesignMatrix(rows, typedCols, "y");

    // intercept + 2 dummies (B and C)
    expect(dm.columns).toHaveLength(3);
    expect(dm.columns[1]!.name).toBe("group");
    expect(dm.columns[1]!.level).toBe("B");
    expect(dm.columns[2]!.name).toBe("group");
    expect(dm.columns[2]!.level).toBe("C");

    // row 0 (A) → both dummies = 0
    expect(dm.X[0]![1]).toBe(0);
    expect(dm.X[0]![2]).toBe(0);
    // row 1 (B) → dummy B = 1, dummy C = 0
    expect(dm.X[1]![1]).toBe(1);
    expect(dm.X[1]![2]).toBe(0);
    // row 2 (C) → dummy B = 0, dummy C = 1
    expect(dm.X[2]![1]).toBe(0);
    expect(dm.X[2]![2]).toBe(1);
  });
});

// ------------------------------------------------------------------ complete-case filter removes "?" and ""

describe("complete-case filter removes missing values before matrix building", () => {
  it('"?" in a selected column is dropped before matrix building', () => {
    const rawRows: RawRow[] = [
      row({ x: "1.0", y: "2.0" }),
      row({ x: "?", y: "3.0" }),  // missing
      row({ x: "2.0", y: "4.0" }),
    ];

    const { rows: filtered, droppedRows } = completeCaseFilter(rawRows, ["x", "y"]);
    expect(filtered).toHaveLength(2);
    expect(droppedRows).toBe(1);

    const typedCols: TypedColumn[] = [
      { name: "x", type: "continuous" },
      { name: "y", type: "continuous" },
    ];
    const dm = buildDesignMatrix(filtered, typedCols, "y", droppedRows);
    expect(dm.droppedRows).toBe(1);
    expect(dm.X).toHaveLength(2);
    expect(dm.y).toHaveLength(2);
  });

  it('"" (empty string) in a selected column is dropped', () => {
    const rawRows: RawRow[] = [
      row({ x: "1.0", y: "2.0" }),
      row({ x: "", y: "3.0" }),   // empty → missing
      row({ x: "2.0", y: "4.0" }),
      row({ x: "3.0", y: "5.0" }),
      row({ x: "4.0", y: "6.0" }),
    ];

    const { rows: filtered, droppedRows } = completeCaseFilter(rawRows, ["x", "y"]);
    expect(filtered).toHaveLength(4);
    expect(droppedRows).toBe(1);

    const typedCols: TypedColumn[] = [
      { name: "x", type: "continuous" },
      { name: "y", type: "continuous" },
    ];
    const dm = buildDesignMatrix(filtered, typedCols, "y", droppedRows);
    // All cells in X must be finite
    for (const xRow of dm.X) {
      for (const v of xRow) {
        expect(Number.isFinite(v)).toBe(true);
      }
    }
    expect(dm.X.length).toBe(dm.y.length);
  });

  it("X.length === y.length after filtering", () => {
    const rawRows: RawRow[] = [
      row({ x: "1", y: "10" }),
      row({ x: "?", y: "20" }),
      row({ x: "3", y: "30" }),
      row({ x: undefined, y: "40" }),
      row({ x: "5", y: "50" }),
    ];

    const { rows: filtered, droppedRows } = completeCaseFilter(rawRows, ["x", "y"]);
    const typedCols: TypedColumn[] = [
      { name: "x", type: "continuous" },
      { name: "y", type: "continuous" },
    ];
    const dm = buildDesignMatrix(filtered, typedCols, "y", droppedRows);
    expect(dm.X.length).toBe(dm.y.length);
  });
});

// ------------------------------------------------------------------ BAD_OUTCOME for categorical outcome

describe("BAD_OUTCOME EngineError for categorical outcome", () => {
  it("throws BAD_OUTCOME when the outcome column is categorical (3+ distinct values)", () => {
    const rows: RawRow[] = [
      row({ grade: "A", x: "1" }),
      row({ grade: "B", x: "2" }),
      row({ grade: "C", x: "3" }),
    ];

    const typedCols: TypedColumn[] = [
      { name: "grade", type: "categorical", levels: ["A", "B", "C"] },
      { name: "x", type: "continuous" },
    ];

    expect(() => buildDesignMatrix(rows, typedCols, "grade")).toThrow();

    try {
      buildDesignMatrix(rows, typedCols, "grade");
    } catch (e) {
      const err = e as EngineError;
      expect(err.kind).toBe("error");
      expect(err.code).toBe("BAD_OUTCOME");
      expect(err.message).toContain("grade");
    }
  });
});

// ------------------------------------------------------------------ PARSE_ERROR for non-numeric continuous

describe("PARSE_ERROR for non-numeric value in continuous predictor", () => {
  it("throws PARSE_ERROR when a continuous predictor contains a non-numeric value", () => {
    const rows: RawRow[] = [
      row({ x: "1.5", y: "2.0" }),
      row({ x: "not-a-number", y: "3.0" }),
    ];

    const typedCols: TypedColumn[] = [
      { name: "x", type: "continuous" },
      { name: "y", type: "continuous" },
    ];

    expect(() => buildDesignMatrix(rows, typedCols, "y")).toThrow();

    try {
      buildDesignMatrix(rows, typedCols, "y");
    } catch (e) {
      const err = e as EngineError;
      expect(err.kind).toBe("error");
      expect(err.code).toBe("PARSE_ERROR");
      expect(err.message).toContain("x");
      expect(err.message).toContain("not-a-number");
    }
  });

  it("design matrix contains no NaN or ±Infinity for a valid input", () => {
    const rows: RawRow[] = [
      row({ x: "1.0", y: "0" }),
      row({ x: "2.0", y: "1" }),
      row({ x: "3.0", y: "0" }),
    ];

    const typedCols: TypedColumn[] = [
      { name: "x", type: "continuous" },
      { name: "y", type: "binary", binaryValues: ["0", "1"] },
    ];

    const dm = buildDesignMatrix(rows, typedCols, "y");
    for (const xRow of dm.X) {
      for (const v of xRow) {
        expect(Number.isFinite(v)).toBe(true);
      }
    }
    for (const v of dm.y) {
      expect(Number.isFinite(v)).toBe(true);
    }
  });
});

// ------------------------------------------------------------------ intercept column

describe("intercept column", () => {
  it("column 0 of X is all 1.0", () => {
    const rows: RawRow[] = [
      row({ x: "1", y: "0" }),
      row({ x: "2", y: "1" }),
      row({ x: "3", y: "0" }),
    ];
    const typedCols: TypedColumn[] = [
      { name: "x", type: "continuous" },
      { name: "y", type: "binary", binaryValues: ["0", "1"] },
    ];
    const dm = buildDesignMatrix(rows, typedCols, "y");
    for (const xRow of dm.X) {
      expect(xRow[0]).toBe(1.0);
    }
  });
});

// ------------------------------------------------------------------ numeric binary "0.0"/"1.0" regression

describe('numeric binary with decimal notation "0.0"/"1.0" � stays single column', () => {
  it('"0.0"/"1.0" binary column is treated as numeric 0/1, not dummy-encoded', () => {
    const rows: RawRow[] = [
      row({ sex: "0.0", y: "2.0" }),
      row({ sex: "1.0", y: "3.0" }),
      row({ sex: "0.0", y: "1.5" }),
      row({ sex: "1.0", y: "4.0" }),
    ];
    const typedCols: TypedColumn[] = [
      { name: "sex", type: "binary", binaryValues: ["0.0", "1.0"] },
      { name: "y", type: "continuous" },
    ];
    const dm = buildDesignMatrix(rows, typedCols, "y");

    // Should be intercept + 1 column (not a dummy pair)
    expect(dm.columns).toHaveLength(2);
    expect(dm.columns[1]!.level).toBeUndefined();

    // Values must be numeric 0 and 1, not NaN
    const sexVals = col(dm.X, 1);
    expect(sexVals).toEqual([0, 1, 0, 1]);
    for (const v of sexVals) expect(Number.isFinite(v)).toBe(true);
  });

  it('"1.0"/"0.0" (inverted frequency order) still maps 0.0�0, 1.0�1', () => {
    const rows: RawRow[] = [
      row({ flag: "1.0", y: "1.0" }),
      row({ flag: "0.0", y: "2.0" }),
      row({ flag: "1.0", y: "3.0" }),
    ];
    // "1.0" appears first/more � binaryValues[0]="1.0", binaryValues[1]="0.0"
    const typedCols: TypedColumn[] = [
      { name: "flag", type: "binary", binaryValues: ["1.0", "0.0"] },
      { name: "y", type: "continuous" },
    ];
    const dm = buildDesignMatrix(rows, typedCols, "y");
    expect(dm.columns).toHaveLength(2);
    expect(dm.columns[1]!.level).toBeUndefined();
    // parseFloat("1.0") = 1, parseFloat("0.0") = 0 � values must be finite
    const flagVals = col(dm.X, 1);
    for (const v of flagVals) expect(Number.isFinite(v)).toBe(true);
    expect(flagVals).toEqual([1, 0, 1]);
  });

  it('"0"/"1" (integer strings) still works after the fix', () => {
    const rows: RawRow[] = [row({ x: "0", y: "5" }), row({ x: "1", y: "10" })];
    const typedCols: TypedColumn[] = [
      { name: "x", type: "binary", binaryValues: ["0", "1"] },
      { name: "y", type: "continuous" },
    ];
    const dm = buildDesignMatrix(rows, typedCols, "y");
    expect(dm.columns).toHaveLength(2);
    expect(col(dm.X, 1)).toEqual([0, 1]);
  });
});

// ------------------------------------------------------------------ positiveClass wiring (Req 3.5)

describe("positiveClass on the design matrix", () => {
  it("binary outcome records the RAW value mapped to 1 (binaryValues[1])", () => {
    const rows: RawRow[] = [
      row({ x: "1", y: "absent" }),
      row({ x: "2", y: "present" }),
      row({ x: "3", y: "absent" }),
      row({ x: "4", y: "present" }),
    ];
    const typedCols: TypedColumn[] = [
      { name: "x", type: "continuous" },
      { name: "y", type: "binary", binaryValues: ["absent", "present"] },
    ];
    const dm = buildDesignMatrix(rows, typedCols, "y");
    expect(dm.positiveClass).toBe("present");
    // and the mapping itself: present → 1, absent → 0
    expect(Array.from(dm.y)).toEqual([0, 1, 0, 1]);
  });

  it("continuous outcome leaves positiveClass undefined", () => {
    const rows: RawRow[] = [
      row({ x: "1", y: "2.0" }),
      row({ x: "2", y: "3.0" }),
      row({ x: "3", y: "1.5" }),
    ];
    const typedCols: TypedColumn[] = [
      { name: "x", type: "continuous" },
      { name: "y", type: "continuous" },
    ];
    const dm = buildDesignMatrix(rows, typedCols, "y");
    expect(dm.positiveClass).toBeUndefined();
  });
});
