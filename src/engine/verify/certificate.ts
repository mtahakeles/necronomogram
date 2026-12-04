import type { EngineError } from "../data/matrix.js";
import { expit } from "../fit/numeric.js";
import { mulberry32 } from "../random.js";
import type { NomogramModel } from "../nomogram/model.js";
import type { AlignmentLayout } from "../nomogram/alignment.js";
import type { PointsLayout } from "../nomogram/points.js";
import { linearPredictor } from "../nomogram/geometry.js";
import {
  alignmentMarkLabels,
  pointsMarkLabels,
  readBackAlignment,
  readBackPoints,
  type Profile,
} from "./readback.js";

export interface Certificate {
  /** Errors in percentage points (logistic) or outcome units (ols). */
  medianAbsError: number;
  p95AbsError: number;
  maxAbsError: number;
  /** Reading error per mark, mm. */
  sigma: number;
  n: number;
  seed: number;
  excludedCount: number;
  marksPerReading: number;
}

export const DEFAULT_SEED = 20261204;

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return NaN;
  const h = (sorted.length - 1) * q;
  const lo = Math.floor(h);
  const hi = Math.min(lo + 1, sorted.length - 1);
  return sorted[lo]! + (h - lo) * (sorted[hi]! - sorted[lo]!);
}

/**
 * Monte Carlo reading-error audit: resample rows with replacement, add σ·z mm
 * (z standard normal from a seeded generator) to every mark of the read-back,
 * and compare the reading with the exact model prediction. The same seed gives
 * the same z for every σ. Requirements 8.1-8.11 (statistics.md section 6).
 */
export function runCertificate(
  layout: AlignmentLayout | PointsLayout,
  model: NomogramModel,
  rows: Profile[],
  options: { n?: number; sigma?: number; seed?: number } = {},
): Certificate | EngineError {
  const n = options.n ?? 10000;
  const sigma = options.sigma ?? 0.5;
  const seed = options.seed ?? DEFAULT_SEED;
  if (rows.length === 0) return { kind: "error", code: "INSUFFICIENT_DATA", message: "No rows to resample." };
  const rand = mulberry32(seed);
  const normal = (): number => {
    const u1 = Math.max(rand(), 1e-300);
    const u2 = rand();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };
  const labels = layout.kind === "alignment" ? alignmentMarkLabels(model) : pointsMarkLabels(model);
  const scale = model.modelKind === "logistic" ? 100 : 1;
  const errors: number[] = [];
  let excluded = 0;
  for (let i = 0; i < n; i++) {
    const row = rows[Math.floor(rand() * rows.length)]!;
    const offsets: Record<string, number> = {};
    for (const l of labels) offsets[l] = sigma * normal();
    const res =
      layout.kind === "alignment"
        ? readBackAlignment(layout, model, row, offsets)
        : readBackPoints(layout, model, row, offsets);
    if ("kind" in res) {
      excluded++;
      continue;
    }
    const lp = linearPredictor(model, row);
    const exact = model.modelKind === "logistic" ? expit(lp) : lp;
    errors.push(Math.abs(res.reading - exact) * scale);
  }
  errors.sort((a, b) => a - b);
  return {
    medianAbsError: quantile(errors, 0.5),
    p95AbsError: quantile(errors, 0.95),
    maxAbsError: errors.length ? errors[errors.length - 1]! : NaN,
    sigma,
    n,
    seed,
    excludedCount: excluded,
    marksPerReading: labels.length,
  };
}
