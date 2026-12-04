import type { NomogramModel, PredictorSpec } from "./model.js";

/** A4 landscape printable area in mm. */
export const SHEET_WIDTH = 277;
export const SHEET_HEIGHT = 190;

/** [min c_j, max c_j] over the display range, in model units. */
export function contributionBounds(p: PredictorSpec): [number, number] {
  if (p.kind === "continuous") {
    const a = p.contribution(p.displayMin);
    const b = p.contribution(p.displayMax);
    return [Math.min(a, b), Math.max(a, b)];
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (const l of p.levels) {
    const c = p.contribution(l);
    lo = Math.min(lo, c);
    hi = Math.max(hi, c);
  }
  return [lo, hi];
}

/** Contribution of one profile value; NaN when the value is out of range or not a level. */
export function contributionOf(p: PredictorSpec, value: number | string): number {
  if (p.kind === "continuous") {
    const x = typeof value === "number" ? value : Number(value);
    const tol = 1e-9 * Math.max(1, Math.abs(p.displayMax - p.displayMin));
    if (!Number.isFinite(x) || x < p.displayMin - tol || x > p.displayMax + tol) return NaN;
    return p.contribution(x);
  }
  return p.contribution(String(value));
}

/** Linear predictor b0 + Σ c_j for a profile (model units). */
export function linearPredictor(model: NomogramModel, profile: Record<string, number | string>): number {
  let lp = model.intercept;
  for (const p of model.predictors) lp += contributionOf(p, profile[p.name] ?? NaN);
  return lp;
}

/** Converts a raw CSV row (all strings) into a profile: numbers for continuous predictors, levels for discrete ones. */
export function profileFromRow(model: NomogramModel, row: Record<string, string | undefined>): Record<string, number | string> {
  const out: Record<string, number | string> = {};
  for (const p of model.predictors) {
    const raw = (row[p.name] ?? "").trim();
    if (p.kind === "continuous") out[p.name] = Number(raw);
    else {
      const exact = p.levels.find((l) => l === raw);
      out[p.name] = exact ?? p.levels.find((l) => Number(l) === Number(raw) && raw !== "") ?? raw;
    }
  }
  return out;
}
