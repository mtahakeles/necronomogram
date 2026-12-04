import type { EngineError } from "../data/matrix.js";
import type { NomogramModel } from "./model.js";
import { contributionBounds } from "./geometry.js";
import { continuousTicks, discreteTicks, resultTicks, type Tick } from "./ticks.js";

/** One horizontal axis of the points nomogram; tick positions are x in mm from the axis start. */
export interface PointsRow {
  title: string;
  /** Predictor name, or "points" / "total" / "result". */
  role: string;
  /** y of the axis in mm from the top of the chart area. */
  y: number;
  ticks: Tick[];
}

export interface PointsLayout {
  kind: "points";
  /** Usable axis width in mm (labels column excluded). */
  width: number;
  height: number;
  /** mm per point on the Points axis and predictor axes. */
  mmPerPoint: number;
  /** mm per point on the Total Points and result axes. */
  mmPerTotalPoint: number;
  rMax: number;
  sumMin: number;
  totalRange: number;
  rows: PointsRow[];
  overlapWarning: boolean;
}

/** Axis width available after a 50 mm label column on A4 landscape (277 mm). */
export const POINTS_AXIS_WIDTH = 220;
const ROW_GAP = 16;

/**
 * Points nomogram in mm: a 0-100 Points axis, one axis per predictor, a Total
 * Points axis and a result axis (statistics.md section 3). Requirements 2.1-2.7.
 */
export function buildPointsLayout(model: NomogramModel): PointsLayout | EngineError {
  const bounds = model.predictors.map((p) => contributionBounds(p));
  const ranges = bounds.map(([lo, hi]) => hi - lo);
  const rMax = Math.max(...ranges);
  const sumMin = bounds.reduce((s, [lo]) => s + lo, 0);
  const totalRange = ranges.reduce((s, r) => s + (100 * r) / rMax, 0);
  const W = POINTS_AXIS_WIDTH;
  const s = W / 100;
  const sT = W / totalRange;
  const rows: PointsRow[] = [];
  let y = 10;
  rows.push({ title: "Points", role: "points", y, ticks: continuousTicks([0, 100], (v) => v * s, 10) });
  model.predictors.forEach((p, j) => {
    y += ROW_GAP;
    const lo = bounds[j]![0];
    const pts = (c: number): number => (100 * (c - lo)) / rMax;
    const ticks =
      p.kind === "continuous"
        ? continuousTicks([p.displayMin, p.displayMax], (v) => pts(p.contribution(v)) * s, 10)
        : discreteTicks(p.levels, (l) => pts(p.contribution(l)) * s, 10);
    rows.push({ title: p.name, role: p.name, y, ticks });
  });
  y += ROW_GAP;
  rows.push({ title: "Total points", role: "total", y, ticks: continuousTicks([0, totalRange], (v) => v * sT, 10) });
  y += ROW_GAP;
  const b0 = model.intercept;
  const rt = resultTicks(
    model.modelKind,
    (lp) => ((100 * (lp - b0 - sumMin)) / rMax) * sT,
    W,
    10,
    [b0 + sumMin, b0 + sumMin + (totalRange * rMax) / 100],
  );
  rows.push({
    title: model.modelKind === "logistic" ? "Probability" : "Predicted value",
    role: "result",
    y,
    ticks: rt.ticks,
  });
  const height = y + 10;
  if (height > 190) {
    return { kind: "error", code: "DOES_NOT_FIT", message: `The points chart needs ${height} mm of height; A4 landscape allows 190 mm.` };
  }
  return { kind: "points", width: W, height, mmPerPoint: s, mmPerTotalPoint: sT, rMax, sumMin, totalRange, rows, overlapWarning: rt.overlapWarning };
}
