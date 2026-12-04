import type { EngineError } from "../data/matrix.js";
import type { NomogramModel, PredictorSpec } from "./model.js";
import { contributionBounds, SHEET_HEIGHT, SHEET_WIDTH } from "./geometry.js";
import { continuousTicks, discreteTicks, resultTicks, type Tick } from "./ticks.js";

/** A vertical scale y = m·u + o (mm, y up from the bottom) at horizontal position x (mm). */
export interface Scale {
  x: number;
  m: number;
  o: number;
}

export interface VariableScale extends Scale {
  predictorName: string;
  ticks: Tick[];
}

export interface AlignmentLayout {
  kind: "alignment";
  /** H: height of every scale in mm. */
  height: number;
  /** Rightmost line x in mm. */
  width: number;
  variableScales: VariableScale[];
  pivotScales: Scale[];
  resultScale: Scale & { ticks: Tick[]; overlapWarning: boolean };
}

/** Minimum gap between any two vertical lines (statistics.md section 4). */
export const MIN_GAP = 8;

/** Combining step: the scale of w = u + v from left scale L and right scale R (Requirement 3.3). */
export function combine(L: Scale, R: Scale): Scale {
  const s = L.m + R.m;
  return {
    x: L.x + ((R.x - L.x) * L.m) / s,
    m: (L.m * R.m) / s,
    o: (R.m * L.o + L.m * R.o) / s,
  };
}

function farFromAll(x: number, lines: number[]): boolean {
  return lines.every((l) => Math.abs(l - x) >= MIN_GAP - 1e-9);
}

function variableTicks(p: PredictorSpec, sc: Scale): Tick[] {
  if (p.kind === "continuous") {
    return continuousTicks([p.displayMin, p.displayMax], (v) => sc.m * p.contribution(v) + sc.o, 3.5);
  }
  return discreteTicks(p.levels, (l) => sc.m * p.contribution(l) + sc.o);
}

/**
 * Alignment nomogram in mm: variable scales, chained pivot scales and a labelled
 * result scale, with every pair of vertical lines at least 8 mm apart and the
 * chart inside 277 × 190 mm. Requirements 3.1-3.7, 4.1-4.3, 5.1-5.5.
 */
export function buildAlignmentLayout(
  model: NomogramModel,
  options: { height?: number } = {},
): AlignmentLayout | EngineError {
  const H = Math.min(options.height ?? 150, SHEET_HEIGHT);
  const ps = model.predictors;
  const k = ps.length;
  const vs: Scale[] = ps.map((p) => {
    const [lo, hi] = contributionBounds(p);
    const m = H / (hi - lo);
    return { x: 0, m, o: -m * lo };
  });

  const pivots: Scale[] = [];
  const lines: number[] = [0];
  let left: Scale = vs[0]!;
  for (let i = 1; i < k; i++) {
    const right = vs[i]!;
    let x = Math.max(...lines) + MIN_GAP;
    let w = combine(left, { ...right, x });
    // Bounded scan: push the next variable scale right until its own pivot is clear of every line.
    while (!(farFromAll(w.x, [...lines, x])) && x <= SHEET_WIDTH * 4) {
      x += 0.05;
      w = combine(left, { ...right, x });
    }
    right.x = x;
    lines.push(x, w.x);
    pivots.push(w);
    left = w;
  }
  const width = Math.max(...lines);
  if (width > SHEET_WIDTH + 1e-9) {
    return {
      kind: "error",
      code: "DOES_NOT_FIT",
      message: `The alignment chart needs ${width.toFixed(1)} mm of width; A4 landscape allows ${SHEET_WIDTH} mm. Try a different predictor order.`,
    };
  }

  const result = pivots[pivots.length - 1]!;
  let sMin = 0;
  let sMax = 0;
  for (const p of ps) {
    const [lo, hi] = contributionBounds(p);
    sMin += lo;
    sMax += hi;
  }
  const b0 = model.intercept;
  const rt = resultTicks(model.modelKind, (lp) => result.m * (lp - b0) + result.o, H, 3.5, [b0 + sMin, b0 + sMax]);

  return {
    kind: "alignment",
    height: H,
    width,
    variableScales: ps.map((p, i) => ({ ...vs[i]!, predictorName: p.name, ticks: variableTicks(p, vs[i]!) })),
    pivotScales: pivots.slice(0, -1),
    resultScale: { ...result, ticks: rt.ticks, overlapWarning: rt.overlapWarning },
  };
}
