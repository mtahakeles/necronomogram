// Validates: model-engine Requirements 7.1, 7.2, 7.4

import { describe, expect, it } from "vitest";
import * as engine from "../../src/engine/index.js";
import {
  buildDesignMatrix,
  fitLogistic,
  fitOLS,
  parseCSV,
  typeColumns,
  type DesignMatrix,
  type EngineError,
  type TypedColumn,
} from "../../src/engine/index.js";

/** Hand-built design matrix: intercept column plus the given predictor columns. */
function makeDm(cols: number[][], y: number[]): DesignMatrix {
  const n = y.length;
  return {
    X: Array.from({ length: n }, (_, i) => Float64Array.from([1, ...cols.map((c) => c[i]!)])),
    y: Float64Array.from(y),
    droppedRows: 0,
    columns: [{ name: "Intercept" }, ...cols.map((_, j) => ({ name: `x${j}` }))],
  };
}

/** Run `fn` and return the thrown value (fails the test if nothing is thrown). */
function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error("expected function to throw");
}

/** Assert `e` is an EngineError with the exact code and a non-empty message. */
function expectEngineError(e: unknown, code: EngineError["code"]): void {
  expect(e).toBeTypeOf("object");
  const err = e as EngineError;
  expect(err.kind).toBe("error");
  expect(err.code).toBe(code);
  expect(typeof err.message).toBe("string");
  expect(err.message.trim().length).toBeGreaterThan(0);
}

describe("public engine API: exports (Req 7.1)", () => {
  it("exports every public function and has no default export", () => {
    const names = [
      "parseCSV",
      "typeColumns",
      "completeCaseFilter",
      "buildDesignMatrix",
      "fitOLS",
      "fitLogistic",
      "expit",
      "logit",
      "computeAUC",
      "computeBrier",
      "computeEPV",
      "mulberry32",
      "shuffleInPlace",
    ] as const;
    for (const name of names) {
      expect(typeof engine[name], name).toBe("function");
    }
    expect("default" in engine).toBe(false);
  });
});

describe("public engine API: typed errors are reachable (Req 7.4)", () => {
  it("BAD_OUTCOME: buildDesignMatrix throws for a categorical outcome", () => {
    const parsed = parseCSV("x,g\n1,a\n2,b\n3,c\n4,a\n5,b\n6,c\n");
    const typed = typeColumns(parsed, ["x", "g"]);
    expect(typed.find((c) => c.name === "g")?.type).toBe("categorical");
    expectEngineError(
      thrown(() => buildDesignMatrix(parsed.rows, typed, "g")),
      "BAD_OUTCOME",
    );
  });

  it("BAD_OUTCOME: fitLogistic returns an error for a non-0/1 outcome value", () => {
    const x = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0];
    const y = [0, 1, 0.5, 1, 0, 1, 0, 1, 0, 1];
    expectEngineError(fitLogistic(makeDm([x], y), 1), "BAD_OUTCOME");
  });

  it("RANK_DEFICIENT: fitOLS on a design matrix with a duplicated column", () => {
    const x = Array.from({ length: 20 }, (_, i) => i + 0.5 * Math.sin(i));
    const y = x.map((v, i) => 2 * v + (i % 3));
    expectEngineError(fitOLS(makeDm([x, x], y), 1), "RANK_DEFICIENT");
  });

  it("INSUFFICIENT_DATA: fitOLS with n <= p", () => {
    // n = 3 rows, p = 3 columns (intercept + 2 predictors)
    const dm = makeDm([[1, 2, 4], [3, 1, 2]], [1, 2, 3]);
    expectEngineError(fitOLS(dm, 1), "INSUFFICIENT_DATA");
  });

  it("PARSE_ERROR: buildDesignMatrix throws for a non-numeric continuous value", () => {
    const parsed = parseCSV("x,y\n1,2\nabc,3\n3,4\n");
    const typed: TypedColumn[] = [
      { name: "x", type: "continuous" },
      { name: "y", type: "continuous" },
    ];
    const e = thrown(() => buildDesignMatrix(parsed.rows, typed, "y"));
    expectEngineError(e, "PARSE_ERROR");
    expect((e as EngineError).message).toContain("x");
    expect((e as EngineError).message).toContain("abc");
  });

  it("NOT_CONVERGED: fitLogistic gives up after 50 IRLS iterations on badly scaled data", () => {
    // Found by random search over mixed-scale datasets (predictor scales from
    // 1e-10 to 1e13, two outliers). IRLS makes progress but not enough to meet
    // either convergence criterion within 50 iterations, and the separation
    // fallback (Cholesky failure) is never triggered.
    const X: number[][] = [
      [-4525107857771.218, 0.02677568979561329, 3.559244000352919e-10, 0.0003420878972392529],
      [1709820581600.07, 0.0008578544948250055, 4.111360183451325e-10, 0.0001818713047541678],
      [481789442710.5784, 0.2935315005015582, -3.150417061988265e-10, 0.00003687241999432444],
      [-1421059842687.1, -0.2091067775618285, 4.577545640058816e-10, 0.0004964868384413422],
      [-555861755274.2362, 0.07505845418199897, 1.8462854460813106e-10, 0.00010524117900058628],
      [2125866983551.532, -0.24271257570944726, 0.00030548927281051874, -0.00012420875602401794],
      [4466531202197.075, 0.40097355260513723, -3.4903464955277743e-10, -0.0004442316230852157],
      [3606886870693.4155, 0.34817002434283495, -3.036755861248821e-10, 0.0001732825308572501],
      [-933841702062.6366, -0.13097361382097006, -2.800098191946745e-10, -0.00019116094335913658],
      [727724991738.7963, -0.3234334515873343, 3.5685911169275643e-10, 0.00022847626591101288],
      [-765523721929.6395, 0.42823851900175214, -3.996141653042287e-10, -0.0004523717574775219],
      [-2684300586115.569, -0.35949527611956, -1.6035603103227914e-10, -0.000025021829875186087],
      [-119587432127.44594, 0.07863307488150895, -1.7244818597100676e-10, 0.000330849455203861],
      [2242595092393.458, 0.05851782253012061, -3.1129259523004296e-10, -0.00017115991981700063],
    ];
    const y = [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1];
    const cols = [0, 1, 2, 3].map((j) => X.map((row) => row[j]!));

    const result = fitLogistic(makeDm(cols, y), 1);

    expectEngineError(result, "NOT_CONVERGED");
    expect((result as EngineError).message).toMatch(/converge/i);
  });
});

describe("public engine API: purity (Req 7.2)", () => {
  it("runs in an environment without window or document", () => {
    expect(typeof window).toBe("undefined");
    expect(typeof document).toBe("undefined");
  });

  it("importing the barrel does not touch window or document", async () => {
    const g = globalThis as Record<string, unknown>;
    const saved = new Map<string, PropertyDescriptor | undefined>();
    for (const key of ["window", "document"]) {
      saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
      Object.defineProperty(globalThis, key, {
        configurable: true,
        get() {
          throw new Error(`engine touched ${key} at import time`);
        },
      });
    }
    try {
      // Cache-busting query forces a fresh evaluation of the barrel module.
      const mod = (await import(
        /* @vite-ignore */ `../../src/engine/index.js?purity=${Date.now()}`
      )) as typeof engine;
      expect(typeof mod.parseCSV).toBe("function");
      expect(typeof mod.fitOLS).toBe("function");
    } finally {
      for (const [key, desc] of saved) {
        if (desc === undefined) delete g[key];
        else Object.defineProperty(globalThis, key, desc);
      }
    }
    expect(typeof window).toBe("undefined");
    expect(typeof document).toBe("undefined");
  });
});
