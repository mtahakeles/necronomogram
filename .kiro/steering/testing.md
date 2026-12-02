---
inclusion: fileMatch
fileMatchPattern: ["tests/**/*.ts", "src/engine/**/*.ts"]
---

# Testing strategy

## Principle
The product's promise is "the paper chart gives the same answer as the model". That promise is only as good as our property-based tests. Example tests are for documentation; properties are for confidence.

## Tools
- `vitest` + `fast-check`. Default 200 runs per property locally, 1,000 in `npm run verify` (env `FC_RUNS`).
- Seed from env `FC_SEED` when set; always print the seed on failure.
- Numeric comparisons use explicit tolerances, never `toBe` on floats. Default absolute tolerance for geometry `1e-9` mm, for probabilities `1e-9`.

## Generators (put shared ones in `tests/properties/arbitraries.ts`)
- Coefficients: finite doubles in [−5, 5], excluding |b| < 1e-6 (an axis with zero range cannot be drawn; that case has its own example test).
- Predictor ranges: min < max, width ≥ 1e-3, values in [−1e4, 1e4].
- Number of predictors k in [2, 6]; mix of continuous and categorical (2–5 levels).
- Datasets for fitting: generate X, then y from a known model, n in [50, 400].

## Required properties (minimum set; name tests after them)
1. **Logistic 2×2 closed form:** with one binary predictor, the IRLS slope equals the log odds ratio of the 2×2 table (when all cells > 0).
2. **OLS normal equations:** residuals are orthogonal to every column of X (`|Xᵀe|∞ < 1e-8 · scale`).
3. **expit/logit round trip:** `|logit(expit(z)) − z| ≤ 1e-12 + 4e-16 · e^|z|` for z in [−30, 30]; expit output strictly inside (0, 1) for |z| ≤ 30. (A flat 1e-9 tolerance is unachievable in double precision for |z| > ~16, because 1 − expit(z) loses digits; Kiro's property test measured an error of ~1e-3 at z = 30 and proposed this graded bound. Updated 2 Dec 2026.)
4. **Points round trip:** for any model and in-range input, reading the points exactly and mapping total points to the result gives the model prediction.
5. **Alignment collinearity:** for any model with 2–6 predictors and any in-range input, the chained straight-line construction lands on the result scale at the y that maps back to the exact model prediction.
6. **Combining step algebra:** the line through two scale points crosses x_W at `m_W(u+v)+o_W`.
7. **Scale monotonicity:** tick positions are strictly monotone in the tick value and lie within [0, H].
8. **Spacing:** no two vertical lines closer than 8 mm; the chart fits 277 × 190 mm.
9. **Certificate sanity:** with σ = 0 the reported max error is < 1e-9; the 95th percentile error is non-decreasing in σ (checked on a fixed seed).
10. **CSV robustness:** parsing never produces NaN in a design matrix; rows with missing selected values are dropped and counted.

## Where tests run
- Kiro hook on every agent save of an engine file runs `npm run test:engine`.
- Kiro hook after every spec task runs `npm run verify`.
- GitHub Actions runs `npm run verify` on every push.
