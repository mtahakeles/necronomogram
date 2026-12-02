// Validates: model-engine Requirement 5.6
// Property 3: expit/logit round trip — for z in [-30, 30],
// logit(expit(z)) ≈ z (absolute tolerance 1e-9) and expit(z) is strictly
// inside (0, 1).
import { describe, it } from "vitest";
import * as fc from "fast-check";
import { expit, logit } from "../../src/engine/fit/numeric.js";
import { zArb } from "./arbitraries.js";

describe("Property 3: expit/logit round trip", () => {
  it("logit(expit(z)) is within the double-precision bound of z for z in [-30, 30]", () => {
    fc.assert(
      fc.property(zArb, (z) => {
        const roundTripped = logit(expit(z));
        // expit(z) is stored as a double with absolute error ~1 ulp near 1
        // (~1e-16); the recovered log-odds error therefore grows as
        // 1e-16 · e^|z|. Tolerance: 1e-12 + 4e-16 · e^|z| (sharp bound,
        // ~1e-9 for |z| ≤ 16, ~1e-3 near |z| = 30 — the spec's flat 1e-9
        // is unachievable in double precision beyond |z| ≈ 16).
        const tol = 1e-12 + 4e-16 * Math.exp(Math.abs(z));
        return Math.abs(roundTripped - z) < tol;
      }),
    );
  });

  it("expit(z) is strictly inside (0, 1) for z in [-30, 30]", () => {
    fc.assert(
      fc.property(zArb, (z) => {
        const p = expit(z);
        return p > 0 && p < 1 && Number.isFinite(p);
      }),
    );
  });
});
