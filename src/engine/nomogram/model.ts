import type { DesignMatrix, EngineError } from "../data/matrix.js";
import type { TypedColumn } from "../data/typing.js";
import type { OlsResult } from "../fit/ols.js";
import type { LogisticResult } from "../fit/logistic.js";

/** One predictor's contribution function and display range inside a Nomogram_Model. */
export type PredictorSpec =
  | {
      kind: "continuous";
      name: string;
      /** Raw x to contribution to the linear predictor (logit units or outcome units). */
      contribution: (x: number) => number;
      displayMin: number;
      displayMax: number;
    }
  | {
      kind: "discrete";
      name: string;
      /** Levels in chart order; index 0 is the reference level (contribution 0). */
      levels: string[];
      /** Level to contribution; NaN for a string that is not a level. */
      contribution: (level: string) => number;
    };

/** Validated input shared by every layout and read-back function. */
export interface NomogramModel {
  modelKind: "logistic" | "ols";
  /** b0, in logit units (logistic) or outcome units (ols). */
  intercept: number;
  /** Predictors in chain order (Requirement 1.6). */
  predictors: PredictorSpec[];
  /** R_j = max c_j - min c_j over the display range, in logit or outcome units. */
  contributionRange: (p: PredictorSpec) => number;
}

/** Options for `buildNomogramModel`. */
export interface NomogramModelOptions {
  displayRange?: "observed" | "percentile";
  /** Predictor names in the desired chain order; must be a permutation of the model's predictors. */
  order?: string[];
}

const MIN_RANGE = 1e-12;

/** Returns the min and max contribution of a predictor over its display range (model units). */
function contributionBounds(p: PredictorSpec): [number, number] {
  if (p.kind === "continuous") {
    const a = p.contribution(p.displayMin);
    const b = p.contribution(p.displayMax);
    return [Math.min(a, b), Math.max(a, b)];
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (const level of p.levels) {
    const c = p.contribution(level);
    if (c < lo) lo = c;
    if (c > hi) hi = c;
  }
  return [lo, hi];
}

/** Linear-interpolated (type 7) quantile of an ascending-sorted array, q in [0, 1], in data units. */
function quantileSorted(sorted: number[], q: number): number {
  const n = sorted.length;
  if (n === 1) return sorted[0]!;
  const h = (n - 1) * q;
  const lo = Math.floor(h);
  const hi = Math.min(lo + 1, n - 1);
  return sorted[lo]! + (h - lo) * (sorted[hi]! - sorted[lo]!);
}

/** Returns the display range [min, max] of design-matrix column `col`, in raw predictor units. */
function displayRangeOf(
  dm: DesignMatrix,
  col: number,
  mode: "observed" | "percentile",
): [number, number] {
  const vals: number[] = dm.X.map((row) => row[col]!);
  vals.sort((a, b) => a - b);
  if (vals.length === 0) return [0, 0];
  if (mode === "percentile") {
    return [quantileSorted(vals, 0.01), quantileSorted(vals, 0.99)];
  }
  return [vals[0]!, vals[vals.length - 1]!];
}

function err(code: EngineError["code"], message: string): EngineError {
  return { kind: "error", code, message };
}

/**
 * Builds and validates a Nomogram_Model from a fit result, its design matrix
 * and its typed columns. Contributions and intercept are in logit units
 * (logistic) or outcome units (ols); display ranges are in raw predictor units.
 * Requirements 1.1-1.6, 10.5
 */
export function buildNomogramModel(
  fit: OlsResult | LogisticResult,
  dm: DesignMatrix,
  typedCols: TypedColumn[],
  options: NomogramModelOptions = {},
): NomogramModel | EngineError {
  const mode = options.displayRange ?? "observed";
  const coefs = fit.coefficients;
  if (coefs.length !== dm.columns.length) {
    return err(
      "UNSUPPORTED_MODEL",
      `Fit has ${coefs.length} coefficients but the design matrix has ${dm.columns.length} columns.`,
    );
  }

  // Group design-matrix columns (index >= 1) by predictor name, in order.
  const groups = new Map<string, number[]>();
  for (let j = 1; j < dm.columns.length; j++) {
    const name = dm.columns[j]!.name;
    const g = groups.get(name);
    if (g === undefined) groups.set(name, [j]);
    else g.push(j);
  }

  const specs: PredictorSpec[] = [];
  for (const [name, cols] of groups) {
    const typed = typedCols.find((c) => c.name === name);
    if (typed === undefined) {
      return err("UNSUPPORTED_MODEL", `Predictor "${name}" has no typed column.`);
    }
    const first = cols[0]!;
    const b = coefs[first]!.estimate;
    if (typed.type === "continuous") {
      const [displayMin, displayMax] = displayRangeOf(dm, first, mode);
      specs.push({
        kind: "continuous",
        name,
        contribution: (x: number) => b * x,
        displayMin,
        displayMax,
      });
    } else if (typed.type === "binary") {
      const bv = typed.binaryValues;
      if (bv === undefined) {
        return err("UNSUPPORTED_MODEL", `Binary predictor "${name}" has no binary values.`);
      }
      // Numeric 0/1 columns have no level in the design matrix.
      const levels = dm.columns[first]!.level === undefined ? ["0", "1"] : [bv[0], bv[1]];
      const map = new Map<string, number>([
        [levels[0]!, 0],
        [levels[1]!, b],
      ]);
      specs.push({
        kind: "discrete",
        name,
        levels,
        contribution: (l: string) => map.get(l) ?? NaN,
      });
    } else {
      const levels = typed.levels;
      if (levels === undefined || levels.length !== cols.length + 1) {
        return err("UNSUPPORTED_MODEL", `Categorical predictor "${name}" does not match its design columns.`);
      }
      const map = new Map<string, number>([[levels[0]!, 0]]);
      cols.forEach((col, i) => map.set(levels[i + 1]!, coefs[col]!.estimate));
      specs.push({
        kind: "discrete",
        name,
        levels: [...levels],
        contribution: (l: string) => map.get(l) ?? NaN,
      });
    }
  }

  if (specs.length < 2 || specs.length > 6) {
    return err(
      "UNSUPPORTED_MODEL",
      `A nomogram needs between 2 and 6 predictors; this model has ${specs.length}.`,
    );
  }
  if (fit.kind === "logistic" && fit.separationFlag) {
    return err(
      "SEPARATION",
      fit.separationMessage ??
        "Complete or quasi-complete separation: estimates are unreliable.",
    );
  }

  const ranges = new WeakMap<PredictorSpec, number>();
  const contributionRange = (p: PredictorSpec): number => {
    const cached = ranges.get(p);
    if (cached !== undefined) return cached;
    const [lo, hi] = contributionBounds(p);
    const r = hi - lo;
    ranges.set(p, r);
    return r;
  };

  for (const p of specs) {
    const r = contributionRange(p);
    if (!(r >= MIN_RANGE)) {
      return err("ZERO_RANGE", `Predictor "${p.name}" has a contribution range below ${MIN_RANGE}; it cannot be drawn.`);
    }
  }

  let ordered: PredictorSpec[];
  if (options.order !== undefined) {
    const byName = new Map(specs.map((p) => [p.name, p]));
    const picked: PredictorSpec[] = [];
    for (const n of options.order) {
      const p = byName.get(n);
      if (p === undefined || picked.includes(p)) {
        return err("UNSUPPORTED_MODEL", `Predictor order must list each model predictor exactly once; problem with "${n}".`);
      }
      picked.push(p);
    }
    if (picked.length !== specs.length) {
      return err("UNSUPPORTED_MODEL", "Predictor order must list every model predictor exactly once.");
    }
    ordered = picked;
  } else {
    ordered = specs
      .map((p, i) => ({ p, i, r: contributionRange(p) }))
      .sort((a, b) => (b.r !== a.r ? b.r - a.r : a.i - b.i))
      .map((e) => e.p);
  }

  return {
    modelKind: fit.kind,
    intercept: coefs[0]!.estimate,
    predictors: ordered,
    contributionRange,
  };
}
