# Requirements Document

## Introduction

Nomogram-engine turns a fitted linear or logistic model (from the model-engine spec) into plain geometry data: a points nomogram and an alignment nomogram, each expressed as lines, ticks and labels in millimetres. It also reads a chart back geometrically (constructs the straight lines a reader would draw and returns the value found on the result scale) and uses that read-back to run a Monte Carlo audit of reading error, the accuracy certificate. The formulas are the contract in sections 3 to 6 of the statistics steering file, and the correctness properties 4 to 9 in the testing steering file are binding.

This spec produces data only. It does not produce SVG or any UI; rendering, the draggable ruler, print and SVG export belong to a later UI spec. All code lives under `src/engine/nomogram/` and `src/engine/verify/`, plus the `certificate` Node script.

## Glossary

- **Layout_Engine**: the pure TypeScript code in `src/engine/nomogram/` that computes points and alignment layouts and ticks.
- **Verifier**: the pure TypeScript code in `src/engine/verify/` that performs geometric read-back and the Monte Carlo audit.
- **Certificate_Script**: the Node script run by `npm run certificate` that builds the heart disease demo model, runs the Verifier and writes `docs/accuracy.md`.
- **Nomogram_Model**: the input to the Layout_Engine: intercept `b0`, model kind ("logistic" or "ols"), and an ordered list of Predictor_Specs, built from a fit result, its design matrix and its typed columns.
- **Predictor_Spec**: one predictor with its name, its kind (Continuous or Discrete), its display range or its ordered levels, and its contribution function `c_j`.
- **Continuous_Predictor**: a predictor with `c_j(x) = b_j · x` over a display range [min, max] of raw values.
- **Discrete_Predictor**: a categorical predictor or a binary predictor, with one tick per level and `c_j(level) = b_level` (0 for the reference level). A numeric 0/1 binary predictor is a Discrete_Predictor with levels "0" and "1".
- **Contribution_Range**: `R_j = max c_j − min c_j` over the display range of predictor j.
- **Profile**: one value (or level) for every predictor in the Nomogram_Model.
- **Chart_Height**: `H`, the height in millimetres of every variable scale; default 150 mm, never more than 190 mm.
- **Scale**: a vertical line `y = m · u + o` at horizontal position `x`, with modulus `m` and offset `o`. `y` is in millimetres, measured upward from the bottom of the chart area.
- **Variable_Scale**: the Scale of one predictor, with `m_j = H / R_j` and `o_j = −m_j · min c_j`.
- **Pivot_Scale**: an unlabelled intermediate Scale `W_i` for `i` from 1 to k−2, created by chaining.
- **Result_Scale**: the last Scale `W_(k−1)`, which carries the sum `S = Σ c_j`.
- **Combining_Step**: the construction in section 4 of the statistics steering file that derives the Scale of `w = u + v` from a left Scale and a right Scale.
- **Points_Layout**: the points nomogram: one horizontal Points axis per predictor, one Total Points axis and one result axis, all in millimetres.
- **Alignment_Layout**: the alignment nomogram: the Variable_Scales, Pivot_Scales and Result_Scale with their x positions, ticks and labels, all in millimetres.
- **Tick**: a mark on an axis with a raw value, a position in millimetres, a label string, a major or minor flag and a label side ("left" or "right").
- **Label_Pitch**: the minimum distance in millimetres between two labels on the same side of one axis: 3.5 mm on vertical Scales; 10 mm on horizontal Points axes (see Requirement 6).
- **Read_Back**: the geometric construction of the straight lines for a Profile and the reading obtained on the result axis.
- **Mark**: one point a reader places on a chart: a value on a Variable_Scale, a crossing on a Pivot_Scale, or the final reading on the Result_Scale (alignment); a value on a Points axis, a total on the Total Points axis, or the final reading on the result axis (points).
- **Reading_Error_Sigma**: `σ`, the standard deviation in millimetres of the independent Normal error added to each Mark along the direction of its axis; default 0.5 mm.
- **Certificate**: the object returned by the Monte Carlo audit: median, 95th percentile and maximum absolute error, plus σ, N, the seed and the count of excluded profiles.
- **A4_Area**: the printable area of an A4 landscape sheet, 277 mm wide and 190 mm high.
- **Engine_Error**: the typed error `{ kind: "error", code, message }` already used by the model-engine; this spec adds the codes `ZERO_RANGE`, `DOES_NOT_FIT`, `UNSUPPORTED_MODEL` and `OUT_OF_RANGE`.

## Requirements

### Requirement 1: Nomogram model input

**User Story:** As a developer of the UI and the certificate, I want a single validated model description, so that every layout and read-back works from the same numbers.

#### Acceptance Criteria

1. WHEN a fit result, its design matrix, its typed columns and a display-range choice are provided, THE Layout_Engine SHALL build a Nomogram_Model whose intercept and contribution functions reproduce the fitted linear predictor `LP = b0 + Σ_j c_j(x_j)` for every row of the analysed data within 1e-9 · max(1, |LP|).
2. THE Layout_Engine SHALL set the display range of each Continuous_Predictor to the observed [min, max] by default, and to the [1st, 99th] percentile range WHERE the caller selects percentile ranges.
3. IF the number of predictors is less than 2 or greater than 6, THEN THE Layout_Engine SHALL return an Engine_Error with code `UNSUPPORTED_MODEL` and a message stating the allowed range.
4. IF the logistic fit is flagged with separation, THEN THE Layout_Engine SHALL return an Engine_Error with code `SEPARATION` and SHALL NOT produce a layout.
5. IF any predictor has a Contribution_Range below 1e-12, THEN THE Layout_Engine SHALL return an Engine_Error with code `ZERO_RANGE` whose message names that predictor.
6. THE Layout_Engine SHALL order the predictors by descending Contribution_Range by default, with ties broken by the original predictor order, and SHALL use the caller's order WHERE the caller supplies one.

### Requirement 2: Points nomogram layout

**User Story:** As a clinical researcher, I want a classic points nomogram in millimetres, so that I can print a chart whose points add up to a risk.

#### Acceptance Criteria

1. THE Layout_Engine SHALL compute `R_max = max_j R_j` and `points_j(x) = 100 · (c_j(x) − min c_j) / R_max` for every predictor j.
2. THE Layout_Engine SHALL return one Points axis per predictor whose ticks lie at `points_j` values from 0 to `100 · R_j / R_max`, a Total Points axis over `[0, Σ 100 · R_j / R_max]`, and a result axis.
3. THE Layout_Engine SHALL place every axis at a horizontal position that is a constant `s` millimetres per point times its points value, with all axes starting at x = 0.
4. THE Layout_Engine SHALL place on the result axis, for a logistic model, the probabilities `p` of the set {0.01, 0.02, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 0.98, 0.99} at total points `T = 100 · (logit(p) − b0 − Σ_j min c_j) / R_max`, keeping only those with `T` inside the Total Points range.
5. THE Layout_Engine SHALL place on the result axis, for a linear model, nice-number values `ŷ` at total points `T = 100 · (ŷ − b0 − Σ_j min c_j) / R_max`, keeping only those inside the Total Points range.
6. WHEN the Points_Layout is computed, THE Layout_Engine SHALL choose `s` as the largest value not above a caller-supplied maximum for which the layout fits the A4_Area.
7. IF the Points_Layout cannot fit the A4_Area at a Label_Pitch-respecting scale, THEN THE Layout_Engine SHALL return an Engine_Error with code `DOES_NOT_FIT` that states the required width and height in millimetres.
8. FOR ALL valid models and in-range Profiles, summing the points read exactly from each Points axis and mapping the total through the model's result mapping SHALL equal the exact model prediction (`p = expit(LP)` for logistic, `ŷ = LP` for linear) within 1e-9 (correctness property 4: points round trip).

### Requirement 3: Alignment scales and chaining

**User Story:** As a statistics teacher, I want the alignment chart built from the exact combining algebra, so that a straightedge through the scales gives the model's answer.

#### Acceptance Criteria

1. THE Layout_Engine SHALL create one Variable_Scale per predictor with `m_j = H / R_j` and `o_j = −m_j · min c_j`, so that each Variable_Scale spans [0, H] millimetres.
2. WHEN a predictor has a negative contribution slope, THE Layout_Engine SHALL leave the tick values running downward along the Variable_Scale without reversing the Scale.
3. THE Layout_Engine SHALL derive each pivot or result Scale with the Combining_Step: `x_W = x_L + (x_R − x_L) · m_L / (m_L + m_R)`, `m_W = m_L · m_R / (m_L + m_R)` and `o_W = (m_R · o_L + m_L · o_R) / (m_L + m_R)`.
4. THE Layout_Engine SHALL chain the scales so that step 1 combines V1 and V2 into W1, step i ≥ 2 combines W(i−1) as left Scale with V(i+1) as right Scale, and a model with k predictors has exactly k−2 Pivot_Scales and one Result_Scale.
5. THE Layout_Engine SHALL return Pivot_Scales without tick labels.
6. FOR ALL Scales `L` and `R` with positive moduli and all values `u` and `v`, the straight line through `(x_L, m_L·u + o_L)` and `(x_R, m_R·v + o_R)` SHALL cross `x = x_W` at `y = m_W·(u+v) + o_W` within 1e-9 mm (correctness property 6: combining step algebra).
7. THE Layout_Engine SHALL ensure the Result_Scale spans y from 0 mm to H millimetres over `S` from `Σ_j min c_j` to `Σ_j max c_j`.

### Requirement 4: Result scale labels

**User Story:** As a clinician, I want the result scale labelled in probabilities or outcome units, so that I can read the answer without arithmetic.

#### Acceptance Criteria

1. WHEN the model is logistic, THE Layout_Engine SHALL label the Result_Scale with probabilities from the set {0.01, 0.02, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 0.98, 0.99} at `y = m_W · (logit(p) − b0) + o_W`, keeping only labels with y inside [0, H].
2. WHEN the model is linear, THE Layout_Engine SHALL label the Result_Scale with nice-number values `ŷ` at `y = m_W · (ŷ − b0) + o_W`, keeping only labels with y inside [0, H].
3. IF two result-scale labels on the same side are closer than the Label_Pitch, THEN THE Layout_Engine SHALL omit labels by a deterministic rule until every remaining pair respects the Label_Pitch.
4. FOR ALL models with 2 to 6 predictors and all in-range Profiles, the chained straight-line construction SHALL land on the Result_Scale at the y whose inverse mapping equals the exact model prediction within 1e-9 (probability for logistic, outcome units for linear) (correctness property 5: alignment collinearity).

### Requirement 5: Spacing and sheet fit

**User Story:** As a researcher who prints the chart, I want scales that never crowd each other and always fit on A4, so that the printed chart is usable.

#### Acceptance Criteria

1. THE Layout_Engine SHALL place the Variable_Scales left to right in chain order with `x(V1) = 0`.
2. THE Layout_Engine SHALL keep every pair of vertical lines (Variable_Scale, Pivot_Scale or Result_Scale) at least 8 mm apart.
3. IF a Pivot_Scale or the Result_Scale would lie closer than 8 mm to another vertical line, THEN THE Layout_Engine SHALL increase the horizontal gap before the next Variable_Scale and recompute the affected Scales.
4. THE Layout_Engine SHALL keep every line of the Alignment_Layout inside a width of 277 mm and a height of 190 mm, with H not above 190 mm.
5. IF the Alignment_Layout needs more than 277 mm of width after the spacing adjustments, THEN THE Layout_Engine SHALL return an Engine_Error with code `DOES_NOT_FIT` whose message states the required width in millimetres.
6. FOR ALL valid models, THE Layout_Engine SHALL return either a layout in which no two vertical lines are closer than 8 mm and which fits the A4_Area, or an Engine_Error (correctness property 8: spacing).

### Requirement 6: Tick generation

**User Story:** As a reader of the printed chart, I want legible, evenly chosen ticks, so that I can read each value to the precision the chart allows.

#### Acceptance Criteria

1. WHEN a Continuous_Predictor is laid out, THE Layout_Engine SHALL generate major ticks at nice numbers (1, 2 or 5 times a power of ten) inside its display range.
2. THE Layout_Engine SHALL choose the nice-number step as the smallest step for which consecutive major labels on a vertical Scale are at least 3.5 mm apart.
3. THE Layout_Engine SHALL place one minor tick halfway between each pair of adjacent major ticks.
4. WHERE the axis is a horizontal Points axis, THE Layout_Engine SHALL apply a Label_Pitch of 10 mm between consecutive major labels, because horizontal labels are wider than they are tall.
5. WHEN a Discrete_Predictor is laid out, THE Layout_Engine SHALL generate exactly one Tick per level, positioned at `m_j · c_j(level) + o_j` on a vertical Scale.
6. IF two adjacent Tick labels of a Discrete_Predictor are closer than 3.5 mm, THEN THE Layout_Engine SHALL assign alternate label sides ("left", "right") to them.
7. IF two labels on the same side of one axis are still closer than the Label_Pitch after staggering, THEN THE Layout_Engine SHALL set an `overlapWarning` flag naming the predictor in the layout result.
8. FOR ALL Continuous_Predictors, result scales and Points axes, the Tick positions SHALL be strictly monotone in the Tick value and SHALL lie within [0, H] on vertical Scales and within the axis length on horizontal axes (correctness property 7: scale monotonicity).
9. FOR ALL Discrete_Predictors, the Tick positions SHALL be non-decreasing when the levels are ordered by contribution and SHALL lie within [0, H].
10. THE Layout_Engine SHALL format Tick labels with the fewest decimals that represent the step exactly.

### Requirement 7: Geometric read-back

**User Story:** As the developer of the ruler and the certificate, I want to construct the lines a reader would draw for any profile, so that the drawn chart can be checked against the model.

#### Acceptance Criteria

1. WHEN an Alignment_Layout and an in-range Profile are provided, THE Verifier SHALL return the straight line segments of every chain step, the y of every Mark in millimetres, and the final reading converted to the model's prediction scale.
2. THE Verifier SHALL construct step 1 through the Variable_Scale points of V1 and V2, and step i ≥ 2 through the crossing found on W(i−1) and the Variable_Scale point of V(i+1).
3. WHEN a Points_Layout and an in-range Profile are provided, THE Verifier SHALL return the Mark of each Points axis, the Mark on the Total Points axis, and the final reading on the result axis.
4. WHERE per-Mark offsets in millimetres are supplied, THE Verifier SHALL add each offset to its Mark along the axis direction before constructing the next line.
5. WHERE no offsets are supplied, THE Verifier SHALL return a reading equal to the exact model prediction within 1e-9.
6. IF a Profile value lies outside the display range of its predictor or is not a level of its Discrete_Predictor, THEN THE Verifier SHALL return an Engine_Error with code `OUT_OF_RANGE` naming the predictor.
7. THE Verifier SHALL return all lines as plain data (endpoints in millimetres), with no SVG or DOM objects.

### Requirement 8: Monte Carlo reading-error certificate

**User Story:** As a clinician who reads a printed chart, I want to know how large the reading error is, so that I know how far to trust a reading.

#### Acceptance Criteria

1. THE Verifier SHALL draw N = 10,000 Profiles by resampling rows of the analysed data with replacement, using a seeded generator, WHERE the caller does not supply another N.
2. THE Verifier SHALL exclude resampled rows whose values lie outside the display ranges and SHALL report the number excluded in the Certificate.
3. FOR EACH Profile, THE Verifier SHALL add an independent error σ · z to every Mark of the Read_Back, where z is a standard Normal draw from the seeded generator and σ = 0.5 mm by default or a caller-supplied value. The same seed SHALL produce the same z values for every σ, so that results for different σ differ only by the scale factor.
4. FOR EACH Profile, THE Verifier SHALL convert the perturbed final reading to a probability (logistic) or an outcome value (linear) and compare it with the exact model prediction.
5. THE Verifier SHALL report the median, the 95th percentile and the maximum absolute error, in percentage points for logistic models and in outcome units for linear models.
6. THE Verifier SHALL include σ, N, the seed and the number of excluded Profiles in the Certificate.
7. IF the perturbed result-scale reading lies outside the printed result range, THEN THE Verifier SHALL convert it by extending the Scale linearly and SHALL count the Profile in the error statistics.
8. THE Verifier SHALL produce identical Certificates for identical inputs and seeds.
9. WHEN σ = 0, THE Verifier SHALL report a maximum absolute error below 1e-9 (correctness property 9: certificate sanity, part 1).
10. FOR ALL σ values 0 ≤ σ1 < σ2 on a fixed seed, THE Verifier SHALL report a 95th percentile error at σ2 that is not smaller than at σ1 (correctness property 9: certificate sanity, part 2).
11. THE Verifier SHALL compute every reported number from the run; hard-coded error values are excluded.

### Requirement 9: Certificate script and accuracy report

**User Story:** As a judge or reviewer, I want one command that reproduces the accuracy numbers for the demo model, so that the numbers on the chart are checkable.

#### Acceptance Criteria

1. WHEN `npm run certificate` is executed, THE Certificate_Script SHALL replace the placeholder behaviour, load the bundled demo file `heart-cleveland.csv`, and fit logistic regression for outcome `disease` with predictors `age`, `sex`, `cp` (categorical), `thalach`, `exang` and `oldpeak`.
2. THE Certificate_Script SHALL build both the Points_Layout and the Alignment_Layout from that fit and SHALL run the Verifier on each with the default σ, N and a fixed seed.
3. THE Certificate_Script SHALL write `docs/accuracy.md` containing, for each layout, the median, 95th percentile and maximum absolute error in percentage points, plus σ, N, the seed, the number of excluded Profiles, the number of complete cases and the apparent AUC of the fit.
4. THE Certificate_Script SHALL state in `docs/accuracy.md` that exact-geometry agreement (σ = 0) is verified by the property-based test suite, and SHALL include the test count from the last test run read from a vitest result file.
5. IF the test count is not available, THEN THE Certificate_Script SHALL write `TODO(measure)` in place of the count and SHALL exit 0.
6. IF the fit fails, is flagged with separation, or either layout returns an Engine_Error, THEN THE Certificate_Script SHALL print the error message and exit with a non-zero code without overwriting an existing `docs/accuracy.md`.
7. THE Certificate_Script SHALL run under PowerShell and cmd on Windows with Node.js 22 without bash-only syntax, and SHALL write the same `docs/accuracy.md` content on repeated runs except for the test count.

### Requirement 10: Purity, determinism and public API

**User Story:** As the developer of the UI spec, I want a small documented API that is pure and reproducible, so that the UI can call it on every input change.

#### Acceptance Criteria

1. THE Layout_Engine and THE Verifier SHALL contain no React imports, no DOM access and no network calls.
2. THE Layout_Engine and THE Verifier SHALL export their public functions and types from `src/engine/index.ts`, each with a one-line JSDoc stating its units.
3. THE Layout_Engine and THE Verifier SHALL express every geometric value in millimetres and every y measured upward from the bottom of the chart area.
4. THE Layout_Engine and THE Verifier SHALL return identical results for identical inputs and seeds.
5. WHEN a computation fails, THE Layout_Engine and THE Verifier SHALL return an Engine_Error with a descriptive message and SHALL NOT return a partial layout.
6. THE test files for Requirements 2 to 8 SHALL start with a `// Validates: nomogram-engine Requirement N.M` comment, use shared generators from `tests/properties/arbitraries.ts`, and use geometry tolerance 1e-9 mm.

## Out of Scope

- SVG rendering, the draggable ruler, print styling and SVG export (UI spec).
- Axis titles, certificate wording on the page and the disclaimer text (UI spec).
- Models beyond main-effects linear and logistic regression.
- Choosing a better predictor order than the default or the caller's order.
