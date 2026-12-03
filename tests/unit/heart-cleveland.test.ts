// Validates: model-engine Requirements 2.4, 3.1-3.10, 5.1-5.9, 6.1-6.6
// Integration test: bundled Cleveland heart-disease CSV through the public engine API.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseCSV,
  typeColumns,
  completeCaseFilter,
  buildDesignMatrix,
  fitLogistic,
  fitOLS,
} from "../../src/engine/index.js";
import type { DesignMatrix } from "../../src/engine/index.js";

const csvPath = path.join(process.cwd(), "public", "data", "heart-cleveland.csv");
const exists = existsSync(csvPath);

function build(
  outcome: string,
  predictors: string[],
  hints: Record<string, "categorical"> = {},
): DesignMatrix {
  const ds = parseCSV(readFileSync(csvPath, "utf8"));
  const selected = [outcome, ...predictors];
  const { rows, droppedRows } = completeCaseFilter(ds.rows, selected);
  const typed = typeColumns({ rows, columnNames: ds.columnNames }, selected, hints);
  return buildDesignMatrix(rows, typed, outcome, droppedRows);
}

describe.skipIf(!exists)("heart-cleveland demo dataset", () => {
  it("parses 303 rows with the expected columns", () => {
    const ds = parseCSV(readFileSync(csvPath, "utf8"));
    expect(ds.rows).toHaveLength(303);
    for (const c of [
      "age", "sex", "cp", "trestbps", "chol", "fbs", "restecg", "thalach",
      "exang", "oldpeak", "slope", "ca", "thal", "num", "disease",
    ]) {
      expect(ds.columnNames).toContain(c);
    }
  });

  it("drops exactly the rows with missing values in the selected columns", () => {
    const ds = parseCSV(readFileSync(csvPath, "utf8"));
    const isMissing = (v: string | undefined): boolean =>
      v === undefined || v.trim() === "" || v.trim() === "?";
    const countMissing = (cols: string[]): number =>
      ds.rows.filter((r) => cols.some((c) => isMissing(r[c]))).length;

    const none = build("disease", ["age", "sex", "cp", "thalach", "exang", "oldpeak"], { cp: "categorical" });
    expect(none.droppedRows).toBe(0);
    expect(none.X).toHaveLength(303);

    const withCa = build("disease", ["age", "sex", "ca", "thalach"]);
    expect(withCa.droppedRows).toBe(countMissing(["ca"]));
    expect(withCa.X).toHaveLength(303 - withCa.droppedRows);
    expect(withCa.droppedRows).toBeGreaterThan(0);

    const withBoth = build("disease", ["age", "sex", "ca", "thal"]);
    expect(withBoth.droppedRows).toBe(countMissing(["ca", "thal"]));
    expect(withBoth.droppedRows).toBe(6);
    expect(withBoth.X).toHaveLength(297);
  });

  it('keeps "0.0"/"1.0" binary columns as a single 0/1 column', () => {
    const dm = build("disease", ["age", "sex", "fbs", "exang"]);
    for (const name of ["sex", "fbs", "exang"]) {
      const idx = dm.columns
        .map((c, i) => ({ c, i }))
        .filter(({ c }) => c.name === name);
      expect(idx).toHaveLength(1);
      expect(idx[0]!.c.level).toBeUndefined();
      for (const row of dm.X) {
        const v = row[idx[0]!.i]!;
        expect(v === 0 || v === 1).toBe(true);
      }
    }
  });

  it("fits a logistic model with finite, sensible results", () => {
    const dm = build("disease", ["age", "sex", "cp", "thalach", "exang", "oldpeak"], {
      cp: "categorical",
    });
    // cp has 4 levels -> 3 dummies
    expect(dm.columns.filter((c) => c.name === "cp")).toHaveLength(3);

    const r = fitLogistic(dm, 42);
    if (r.kind !== "logistic") throw new Error(`expected logistic, got ${JSON.stringify(r)}`);
    expect(r.coefficients.length).toBe(dm.columns.length);
    for (const c of r.coefficients) {
      expect(Number.isFinite(c.estimate)).toBe(true);
      expect(Number.isFinite(c.se)).toBe(true);
    }
    expect(r.separationFlag).toBe(false);
    expect(r.metrics.apparentAUC).toBeGreaterThanOrEqual(0.5);
    expect(r.metrics.apparentAUC).toBeLessThanOrEqual(1);
    expect(Number.isFinite(r.metrics.epv)).toBe(true);
    expect(r.metrics.epv).toBeGreaterThan(0);
    if (r.metrics.cvAUC !== null) {
      expect(r.metrics.cvAUC).toBeGreaterThan(0.5);
      expect(r.metrics.cvAUC).toBeLessThanOrEqual(1);
    }
    expect(["1", "1.0"]).toContain(r.positiveClass);
    expect(r.positiveClass).toBe(dm.positiveClass);
  });

  it("fits a logistic model including ca (complete-case dropping)", () => {
    const dm = build("disease", ["age", "sex", "ca", "thalach"]);
    const r = fitLogistic(dm, 7);
    if (r.kind !== "logistic") throw new Error(`expected logistic, got ${JSON.stringify(r)}`);
    expect(r.droppedRows).toBe(dm.droppedRows);
    expect(r.droppedRows).toBeGreaterThan(0);
  });

  it("fits OLS for a continuous outcome", () => {
    const dm = build("thalach", ["age", "sex", "oldpeak", "exang"]);
    const r = fitOLS(dm, 42);
    if (r.kind !== "ols") throw new Error(`expected ols, got ${JSON.stringify(r)}`);
    for (const c of r.coefficients) {
      expect(Number.isFinite(c.estimate)).toBe(true);
      expect(Number.isFinite(c.se)).toBe(true);
    }
    expect(r.metrics.apparentR2).toBeGreaterThanOrEqual(0);
    expect(r.metrics.apparentR2).toBeLessThanOrEqual(1);
  });
});
