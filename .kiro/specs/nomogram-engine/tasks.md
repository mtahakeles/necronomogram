# Implementation Plan: nomogram-engine

## Overview

Turn the nomogram-engine design into an incremental implementation sequence. The
plan builds the shared model input first, then ticks, the two layouts, the
read-back, the Monte Carlo certificate and finally the `certificate` script and
public API. Every step ends wired into the project with `npm run verify` passing.

All code is TypeScript (strict mode, `noUncheckedIndexedAccess: true`), pure (no
React, no DOM, no network) and expressed in millimetres with y measured upward
from the bottom of the chart area. Errors are returned as
`{ kind: "error", code, message }`, never thrown. Property tests use vitest +
fast-check with the shared generators in `tests/properties/arbitraries.ts` and a
geometry tolerance of 1e-9 mm. Engine code never imports fast-check.

Key design decisions carried into the tasks:

- Default predictor order: descending contribution range `R_j`, ties broken by
  original order. Demo model at H = 150 mm needs about 177.6 mm of width.
- Monte Carlo error on each mark is `σ · z`, with z drawn from the seeded
  generator; the same seed gives the same z for every σ.
- `npm run certificate` runs `scripts/certificate.mjs`, which calls the
  already-installed `vite-node` on a TypeScript implementation file; no new
  dependency.

## Tasks

- [ ] 1. Nomogram model input — src/engine/nomogram/model.ts
  - [ ] 1.1 Implement `buildNomogramModel`
    - Build intercept, kind and ordered Predictor_Specs (continuous `b_j · x`,
      discrete per-level `b_level`, numeric 0/1 as discrete levels "0"/"1")
      from a fit result, design matrix and typed columns
    - Display range: observed [min, max] by default, [1st, 99th] percentile on
      request
    - Errors: `UNSUPPORTED_MODEL` (k < 2 or > 6), `SEPARATION` pass-through,
      `ZERO_RANGE` naming the predictor; add the four new codes to the shared
      error type
    - Default order by descending `R_j`, caller order when supplied
    - _Requirements: 1.1–1.6, 10.5_
  - [ ] 1.2 Add nomogram generators to `tests/properties/arbitraries.ts`
    - Random NomogramModels (2–6 predictors, mixed continuous/discrete),
      random in-range profiles, random σ pairs
  - [ ] 1.3 Write unit tests for the model input
    - `tests/unit/nomogram-model.test.ts`: LP reproduced within
      1e-9 · max(1, |LP|) on the demo data; k = 1 and k = 7 →
      `UNSUPPORTED_MODEL`; separation → `SEPARATION`; zero range →
      `ZERO_RANGE`; default and caller order
    - _Requirements: 1.1–1.6_

- [ ] 2. Tick generation — src/engine/nomogram/ticks.ts
  - [ ] 2.1 Implement nice-number major ticks (1, 2, 5 × 10ⁿ), smallest step
    meeting the label pitch (3.5 mm vertical, 10 mm horizontal), one minor tick
    between majors, one tick per discrete level, left/right staggering,
    `overlapWarning`, fewest-decimals labels
    - _Requirements: 6.1–6.7, 6.10_
  - [ ] 2.2 Write property test for scale monotonicity
    - **Property 7: Scale monotonicity** — `tests/properties/scale-monotonicity.test.ts`
    - **Validates: Requirements 6.8, 6.9**
  - [ ] 2.3 Write unit tests for tick labels and staggering
    - `tests/unit/ticks.test.ts`: decimal formatting, discrete staggering,
      overlap warning
    - _Requirements: 6.5–6.7, 6.10_

- [ ] 3. Points nomogram layout — src/engine/nomogram/points.ts
  - [ ] 3.1 Implement `buildPointsLayout`: points per predictor, Total Points
    axis, result axis (probabilities for logistic, nice numbers for linear),
    largest scale `s` that fits A4 (277 × 190 mm), `DOES_NOT_FIT` otherwise
    - _Requirements: 2.1–2.7_
  - [ ] 3.2 Write property test for the points round trip
    - **Property 4: Points round trip** — `tests/properties/points-round-trip.test.ts`
    - **Validates: Requirement 2.8**

- [ ] 4. Alignment nomogram layout — src/engine/nomogram/alignment.ts
  - [ ] 4.1 Implement variable scales (`m_j = H / R_j`, `o_j = −m_j · min c_j`),
    the combining step, chaining (k − 2 pivots + result scale), result-scale
    labels with deterministic thinning, the 8 mm spacing rule with recompute,
    and the A4 fit check with `DOES_NOT_FIT`
    - _Requirements: 3.1–3.5, 3.7, 4.1–4.3, 5.1–5.5_
  - [ ] 4.2 Write property test for the combining step
    - **Property 6: Combining step algebra** — `tests/properties/combining-step-algebra.test.ts`
    - **Validates: Requirement 3.6**
  - [ ] 4.3 Write property test for alignment collinearity
    - **Property 5: Alignment collinearity** — `tests/properties/alignment-collinearity.test.ts`
    - **Validates: Requirement 4.4**
  - [ ] 4.4 Write property test for spacing and sheet fit
    - **Property 8: Spacing** — `tests/properties/nomogram-spacing.test.ts`
    - **Validates: Requirement 5.6**
  - [ ] 4.5 Write unit tests for the alignment layout
    - `tests/unit/alignment-layout.test.ts`: negative slope keeps the scale
      direction; a constructed wide model returns `DOES_NOT_FIT`; the demo
      model fits in about 177.6 mm at H = 150 mm
    - _Requirements: 3.2, 5.5_

- [ ] 5. Geometric read-back — src/engine/verify/readback.ts
  - [ ] 5.1 Implement `readBackAlignment` and `readBackPoints`: line segments
    and marks in mm, optional per-mark offsets along the axis, final reading
    on the prediction scale, `OUT_OF_RANGE` naming the predictor
    - _Requirements: 7.1–7.7_
  - [ ] 5.2 Write unit tests for the read-back
    - `tests/unit/readback.test.ts`: zero offsets reproduce the exact
      prediction within 1e-9; out-of-range value and unknown level →
      `OUT_OF_RANGE`
    - _Requirements: 7.5, 7.6_

- [ ] 6. Monte Carlo certificate — src/engine/verify/certificate.ts
  - [ ] 6.1 Implement `runCertificate`: N = 10,000 bootstrap profiles with the
    seeded mulberry32 generator, exclusion count, σ · z offsets on every mark,
    error in percentage points (logistic) or outcome units (linear), median,
    p95 and max, linear extension beyond the printed range
    - _Requirements: 8.1–8.8, 8.11_
  - [ ] 6.2 Write property test for certificate sanity
    - **Property 9: Certificate sanity** — `tests/properties/certificate-sanity.test.ts`
    - **Validates: Requirements 8.9, 8.10**
  - [ ] 6.3 Write unit test for bootstrap resampling on a tiny fixed dataset and seed
    - _Requirements: 8.1, 8.2, 8.8_

- [ ] 7. Certificate script, public API and final verification
  - [ ] 7.1 Replace the placeholder: `scripts/certificate.mjs` runs the
    TypeScript implementation through the installed `vite-node`; fit the demo
    model (`disease ~ age + sex + cp + thalach + exang + oldpeak`, `cp`
    categorical), build both layouts, run both certificates with a fixed seed,
    write `docs/accuracy.md` via temp file then rename; `TODO(measure)` when
    the test count is unavailable; non-zero exit on any error without touching
    an existing report; add `scripts` to the tsconfig `include` if needed
    - _Requirements: 9.1–9.7_
  - [ ] 7.2 Export every new function and type from `src/engine/index.ts` with
    a one-line JSDoc stating units; extend the engine API smoke test
    - _Requirements: 10.1–10.4_
  - [ ] 7.3 Run `npm run certificate` and `npm run verify`; both must pass and
    `docs/accuracy.md` must contain real numbers
    - _Requirements: 9.3, 10.4_
