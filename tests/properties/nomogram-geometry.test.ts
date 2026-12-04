// Validates: nomogram-engine Requirements 2.8, 3.6, 4.4, 5.6, 6.8, 8.9, 8.10
import { describe, it, expect } from "vitest";
import * as fc from "fast-check";
import {
  buildAlignmentLayout,
  buildPointsLayout,
  combine,
  readBackAlignment,
  readBackPoints,
  runCertificate,
  linearPredictor,
  expit,
  MIN_GAP,
  SHEET_WIDTH,
  contributionBounds,
  type NomogramModel,
  type PredictorSpec,
  type Profile,
} from "../../src/engine/index.js";

type Gen =
  | { kind: "continuous"; b: number; lo: number; width: number; t: number }
  | { kind: "discrete"; cs: number[]; pick: number };

const coef = fc.double({ min: -3, max: 3, noNaN: true }).filter((b) => Math.abs(b) > 0.05);
const contGen = fc.record({
  kind: fc.constant("continuous" as const),
  b: coef,
  lo: fc.double({ min: -100, max: 100, noNaN: true }),
  width: fc.double({ min: 1, max: 100, noNaN: true }),
  t: fc.double({ min: 0, max: 1, noNaN: true }),
});
const discGen = fc.record({
  kind: fc.constant("discrete" as const),
  cs: fc.array(coef, { minLength: 1, maxLength: 4 }),
  pick: fc.nat(),
});

/** A random nomogram model with 2-6 predictors plus one in-range profile. */
const modelArb = fc
  .record({
    kind: fc.constantFrom("logistic" as const, "ols" as const),
    b0: fc.double({ min: -3, max: 3, noNaN: true }),
    gens: fc.array(fc.oneof(contGen, discGen), { minLength: 2, maxLength: 6 }),
  })
  .map(({ kind, b0, gens }) => {
    const predictors: PredictorSpec[] = [];
    const profile: Profile = {};
    gens.forEach((g: Gen, i) => {
      const name = `x${i}`;
      if (g.kind === "continuous") {
        predictors.push({ kind: "continuous", name, contribution: (x) => g.b * x, displayMin: g.lo, displayMax: g.lo + g.width });
        profile[name] = g.lo + g.t * g.width;
      } else {
        const levels = ["ref", ...g.cs.map((_, j) => `L${j}`)];
        const map = new Map<string, number>([["ref", 0], ...g.cs.map((c, j) => [`L${j}`, c] as [string, number])]);
        predictors.push({ kind: "discrete", name, levels, contribution: (l) => map.get(l) ?? NaN });
        profile[name] = levels[g.pick % levels.length]!;
      }
    });
    const model: NomogramModel = {
      modelKind: kind,
      intercept: b0,
      predictors,
      contributionRange: (p) => {
        const [lo, hi] = contributionBounds(p);
        return hi - lo;
      },
    };
    return { model, profile };
  });

function exact(model: NomogramModel, profile: Profile): number {
  const lp = linearPredictor(model, profile);
  return model.modelKind === "logistic" ? expit(lp) : lp;
}
const close = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));

describe("Feature: nomogram-engine", () => {
  it("Property 6: the line through two scale points crosses x_W at m_W(u+v)+o_W", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0.01, max: 100, noNaN: true }),
        fc.double({ min: 0.01, max: 100, noNaN: true }),
        fc.double({ min: -100, max: 100, noNaN: true }),
        fc.double({ min: -100, max: 100, noNaN: true }),
        fc.double({ min: 1, max: 200, noNaN: true }),
        fc.double({ min: -10, max: 10, noNaN: true }),
        fc.double({ min: -10, max: 10, noNaN: true }),
        (mL, mR, oL, oR, gap, u, v) => {
          const L = { x: 0, m: mL, o: oL };
          const R = { x: gap, m: mR, o: oR };
          const W = combine(L, R);
          const yL = mL * u + oL;
          const yR = mR * v + oR;
          const y = yL + ((W.x - L.x) / (R.x - L.x)) * (yR - yL);
          expect(Math.abs(y - (W.m * (u + v) + W.o))).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(y)));
        },
      ),
    );
  });

  it("Property 5: the chained straight-line construction reproduces the exact prediction", () => {
    fc.assert(
      fc.property(modelArb, ({ model, profile }) => {
        const layout = buildAlignmentLayout(model);
        if (layout.kind === "error") {
          expect(layout.code).toBe("DOES_NOT_FIT");
          return;
        }
        const rb = readBackAlignment(layout, model, profile);
        if ("kind" in rb) throw new Error(rb.message);
        expect(close(rb.reading, exact(model, profile))).toBe(true);
      }),
    );
  });

  it("Property 4: points read exactly and summed give the exact prediction", () => {
    fc.assert(
      fc.property(modelArb, ({ model, profile }) => {
        const layout = buildPointsLayout(model);
        if (layout.kind === "error") throw new Error(layout.message);
        const rb = readBackPoints(layout, model, profile);
        if ("kind" in rb) throw new Error(rb.message);
        expect(close(rb.reading, exact(model, profile))).toBe(true);
      }),
    );
  });

  it("Property 8: vertical lines are at least 8 mm apart and the chart fits 277 mm, or DOES_NOT_FIT", () => {
    fc.assert(
      fc.property(modelArb, ({ model }) => {
        const layout = buildAlignmentLayout(model);
        if (layout.kind === "error") {
          expect(layout.code).toBe("DOES_NOT_FIT");
          return;
        }
        const xs = [
          ...layout.variableScales.map((s) => s.x),
          ...layout.pivotScales.map((s) => s.x),
          layout.resultScale.x,
        ].sort((a, b) => a - b);
        for (let i = 1; i < xs.length; i++) expect(xs[i]! - xs[i - 1]!).toBeGreaterThanOrEqual(MIN_GAP - 1e-9);
        expect(layout.width).toBeLessThanOrEqual(SHEET_WIDTH + 1e-9);
      }),
    );
  });

  it("Property 7: continuous tick positions are strictly monotone and inside [0, H]", () => {
    fc.assert(
      fc.property(modelArb, ({ model }) => {
        const layout = buildAlignmentLayout(model);
        if (layout.kind === "error") return;
        layout.variableScales.forEach((s, i) => {
          if (model.predictors[i]!.kind !== "continuous") return;
          const ticks = [...s.ticks].sort((a, b) => a.value - b.value);
          const dir = Math.sign(ticks[ticks.length - 1]!.position - ticks[0]!.position);
          for (let j = 1; j < ticks.length; j++) {
            expect(Math.sign(ticks[j]!.position - ticks[j - 1]!.position)).toBe(dir);
          }
          for (const t of ticks) {
            expect(t.position).toBeGreaterThanOrEqual(-1e-9);
            expect(t.position).toBeLessThanOrEqual(layout.height + 1e-9);
          }
        });
      }),
    );
  });

  it("Property 9: certificate error is ~0 at sigma = 0 and the p95 does not decrease with sigma", () => {
    fc.assert(
      fc.property(
        modelArb,
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        ({ model, profile }, a, b) => {
          const layout = buildAlignmentLayout(model);
          if (layout.kind === "error") return;
          const rows = [profile];
          const c0 = runCertificate(layout, model, rows, { n: 50, sigma: 0, seed: 7 });
          if ("kind" in c0) throw new Error(c0.message);
          const scale = model.modelKind === "logistic" ? 100 : Math.max(1, Math.abs(linearPredictor(model, profile)));
          expect(c0.maxAbsError).toBeLessThan(1e-9 * scale);
          const [s1, s2] = a <= b ? [a, b] : [b, a];
          const c1 = runCertificate(layout, model, rows, { n: 50, sigma: s1, seed: 7 });
          const c2 = runCertificate(layout, model, rows, { n: 50, sigma: s2, seed: 7 });
          if ("kind" in c1 || "kind" in c2) throw new Error("certificate failed");
          expect(c2.p95AbsError).toBeGreaterThanOrEqual(c1.p95AbsError - 1e-12);
        },
      ),
      { numRuns: 100 },
    );
  });
});
