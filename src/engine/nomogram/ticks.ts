import { logit } from "../fit/numeric.js";

/** A mark on an axis. `position` is in mm along the axis. */
export interface Tick {
  value: number;
  position: number;
  label: string;
  major: boolean;
  side: "left" | "right";
}

/** Probabilities printed on a logistic result scale (statistics.md section 4). */
export const PROBABILITY_LABELS = [
  0.01, 0.02, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 0.98, 0.99,
];

/** Smallest step of the form 1, 2 or 5 × 10^n that is ≥ `minStep` (data units). */
export function niceStep(minStep: number): number {
  if (!(minStep > 0) || !Number.isFinite(minStep)) return 1;
  const exp = Math.floor(Math.log10(minStep));
  for (let e = exp; e <= exp + 1; e++) {
    for (const f of [1, 2, 5]) {
      const s = f * Math.pow(10, e);
      if (s >= minStep * (1 - 1e-12)) return s;
    }
  }
  return 10 * Math.pow(10, exp + 1);
}

/** Label with the fewest decimals that represent multiples of `step` exactly. */
export function formatTick(value: number, step: number): string {
  const decimals = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  const v = Math.abs(value) < step * 1e-9 ? 0 : value;
  return v.toFixed(Math.min(decimals, 10));
}

/**
 * Nice-number major ticks inside `range` with labels at least `minPitch` mm
 * apart, plus one minor tick halfway between majors (Requirement 6.1-6.3).
 */
export function continuousTicks(
  range: [number, number],
  valueToPosition: (v: number) => number,
  minPitch: number,
): Tick[] {
  const [lo, hi] = range;
  const span = hi - lo;
  if (!(span > 0)) {
    return [{ value: lo, position: valueToPosition(lo), label: formatTick(lo, 1), major: true, side: "left" }];
  }
  const mmPerUnit = Math.abs(valueToPosition(hi) - valueToPosition(lo)) / span;
  const step = niceStep(minPitch / mmPerUnit);
  const ticks: Tick[] = [];
  const first = Math.ceil(lo / step - 1e-9);
  const last = Math.floor(hi / step + 1e-9);
  for (let i = first; i <= last; i++) {
    const v = i * step;
    if (v < lo || v > hi) continue;
    ticks.push({ value: v, position: valueToPosition(v), label: formatTick(v, step), major: true, side: "left" });
    const mid = v + step / 2;
    if (i < last && mid <= hi) {
      ticks.push({ value: mid, position: valueToPosition(mid), label: "", major: false, side: "left" });
    }
  }
  return ticks;
}

/** One tick per level; adjacent labels closer than 3.5 mm alternate sides (Requirement 6.5-6.6). */
export function discreteTicks(levels: string[], levelToPosition: (level: string) => number, minPitch = 3.5): Tick[] {
  const ticks: Tick[] = levels.map((level, i) => ({
    value: i,
    position: levelToPosition(level),
    label: level,
    major: true,
    side: "left" as const,
  }));
  const sorted = [...ticks].sort((a, b) => a.position - b.position);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!;
    const cur = sorted[i]!;
    if (Math.abs(cur.position - prev.position) < minPitch) {
      cur.side = prev.side === "left" ? "right" : "left";
    }
  }
  return ticks;
}

/**
 * Result-scale ticks from the fixed probability set (logistic) or nice numbers (ols),
 * kept only inside [0, axisLength] and thinned deterministically to `minPitch` mm.
 * `lpToPosition` maps the linear predictor (logit or outcome units) to mm.
 * Requirements 2.4-2.5, 4.1-4.3.
 */
export function resultTicks(
  kind: "logistic" | "ols",
  lpToPosition: (lp: number) => number,
  axisLength: number,
  minPitch: number,
  lpRange: [number, number],
): { ticks: Tick[]; overlapWarning: boolean } {
  let candidates: Tick[];
  if (kind === "logistic") {
    candidates = PROBABILITY_LABELS.map((p) => ({
      value: p,
      position: lpToPosition(logit(p)),
      label: String(p),
      major: true,
      side: "left" as const,
    }));
  } else {
    candidates = continuousTicks(lpRange, lpToPosition, minPitch).filter((t) => t.major);
  }
  const inside = candidates
    .filter((t) => t.position >= -1e-9 && t.position <= axisLength + 1e-9)
    .sort((a, b) => a.position - b.position);
  const kept: Tick[] = [];
  let overlapWarning = false;
  for (const t of inside) {
    const last = kept[kept.length - 1];
    if (last === undefined || t.position - last.position >= minPitch) kept.push(t);
    else overlapWarning = true;
  }
  return { ticks: kept, overlapWarning };
}
