import type { EngineError } from "../data/matrix.js";
import { expit } from "../fit/numeric.js";
import type { NomogramModel } from "../nomogram/model.js";
import type { AlignmentLayout } from "../nomogram/alignment.js";
import type { PointsLayout } from "../nomogram/points.js";
import { contributionBounds, contributionOf } from "../nomogram/geometry.js";

export interface Point {
  x: number;
  y: number;
}
export interface LineSegment {
  from: Point;
  to: Point;
}
export interface ReadBackResult {
  lines: LineSegment[];
  marks: { label: string; x: number; y: number }[];
  /** Final reading on the prediction scale (probability or outcome units). */
  reading: number;
}
/** Predictor name → raw value (continuous) or level (discrete). */
export type Profile = Record<string, number | string>;
/** Mark label → offset in mm along its axis. */
export type MarkOffsets = Record<string, number>;

function toPrediction(model: NomogramModel, lp: number): number {
  return model.modelKind === "logistic" ? expit(lp) : lp;
}

function contributions(model: NomogramModel, profile: Profile): number[] | EngineError {
  const cs: number[] = [];
  for (const p of model.predictors) {
    const c = contributionOf(p, profile[p.name] ?? NaN);
    if (!Number.isFinite(c)) {
      return { kind: "error", code: "OUT_OF_RANGE", message: `Value for "${p.name}" is outside its scale or is not a level.` };
    }
    cs.push(c);
  }
  return cs;
}

/** Labels of the marks a reader places on an alignment chart, in drawing order. */
export function alignmentMarkLabels(model: NomogramModel): string[] {
  const k = model.predictors.length;
  return [...model.predictors.map((p) => `V:${p.name}`), ...Array.from({ length: k - 1 }, (_, i) => `W:${i + 1}`)];
}

/** Labels of the marks a reader places on a points chart. */
export function pointsMarkLabels(model: NomogramModel): string[] {
  return [...model.predictors.map((p) => `P:${p.name}`), "T", "R"];
}

/**
 * Straight-line read-back on an alignment chart (y in mm up from the bottom):
 * line 1 through V1 and V2, line i through the crossing on W(i−1) and V(i+1).
 * Requirements 7.1, 7.2, 7.4-7.7.
 */
export function readBackAlignment(
  layout: AlignmentLayout,
  model: NomogramModel,
  profile: Profile,
  offsets: MarkOffsets = {},
): ReadBackResult | EngineError {
  const cs = contributions(model, profile);
  if (!Array.isArray(cs)) return cs;
  const vs = layout.variableScales;
  const pivots = [...layout.pivotScales, layout.resultScale];
  const marks: ReadBackResult["marks"] = [];
  const lines: LineSegment[] = [];
  const vy = vs.map((s, i) => s.m * cs[i]! + s.o + (offsets[`V:${model.predictors[i]!.name}`] ?? 0));
  vs.forEach((s, i) => marks.push({ label: `V:${model.predictors[i]!.name}`, x: s.x, y: vy[i]! }));
  let left: Point = { x: vs[0]!.x, y: vy[0]! };
  for (let i = 1; i < vs.length; i++) {
    const right: Point = { x: vs[i]!.x, y: vy[i]! };
    const w = pivots[i - 1]!;
    const t = (w.x - left.x) / (right.x - left.x);
    const y = left.y + t * (right.y - left.y) + (offsets[`W:${i}`] ?? 0);
    lines.push({ from: left, to: right });
    left = { x: w.x, y };
    marks.push({ label: `W:${i}`, x: w.x, y });
  }
  const r = layout.resultScale;
  const lp = (left.y - r.o) / r.m + model.intercept;
  return { lines, marks, reading: toPrediction(model, lp) };
}

/**
 * Read-back on a points chart: each value is projected up to the Points axis,
 * points are summed, the total is marked on the Total Points axis and read on
 * the result axis directly below. Requirements 7.3-7.7.
 */
export function readBackPoints(
  layout: PointsLayout,
  model: NomogramModel,
  profile: Profile,
  offsets: MarkOffsets = {},
): ReadBackResult | EngineError {
  const cs = contributions(model, profile);
  if (!Array.isArray(cs)) return cs;
  const s = layout.mmPerPoint;
  const sT = layout.mmPerTotalPoint;
  const pointsRow = layout.rows[0]!;
  const lines: LineSegment[] = [];
  const marks: ReadBackResult["marks"] = [];
  let total = 0;
  model.predictors.forEach((p, j) => {
    const lo = contributionBounds(p)[0];
    const exactX = ((100 * (cs[j]! - lo)) / layout.rMax) * s;
    const row = layout.rows[j + 1]!;
    const x = exactX + (offsets[`P:${p.name}`] ?? 0);
    lines.push({ from: { x: exactX, y: row.y }, to: { x, y: pointsRow.y } });
    marks.push({ label: `P:${p.name}`, x, y: pointsRow.y });
    total += x / s;
  });
  const totalRow = layout.rows[layout.rows.length - 2]!;
  const resultRow = layout.rows[layout.rows.length - 1]!;
  const xT = total * sT + (offsets["T"] ?? 0);
  const xR = xT + (offsets["R"] ?? 0);
  marks.push({ label: "T", x: xT, y: totalRow.y }, { label: "R", x: xR, y: resultRow.y });
  lines.push({ from: { x: xT, y: totalRow.y }, to: { x: xR, y: resultRow.y } });
  const lp = model.intercept + layout.sumMin + ((xR / sT) * layout.rMax) / 100;
  return { lines, marks, reading: toPrediction(model, lp) };
}
